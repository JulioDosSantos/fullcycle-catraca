"""Verificações independentes complementares. Execute no clone limpo do Catraca."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import re
import subprocess
import sys
from threading import Barrier
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


BASE = sys.argv[1].rstrip("/")
assert BASE.startswith(("http://127.0.0.1:", "http://localhost:"))
KEY = "catraca-demo-partner-2026"
SUFFIX = uuid4().hex[:8]
FUTURE = (datetime.now(timezone.utc) + timedelta(days=30)).strftime("%Y-%m-%dT20:45")
PAST = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%dT20:45")
ORGANIZERS = (
    ("organizador.a@catraca.test", "CatracaDemo-A1"),
    ("organizador.b@catraca.test", "CatracaDemo-B1"),
)
SEED_PARTICIPANT = ("participante@catraca.test", "CatracaDemo-P1")
NEW_ACCOUNT = (f"qa-{SUFFIX}@example.test", "CatracaDemo-QA1")
ROUTE = "/organizador/eventos/"


def evidence(*fields):
    print(*fields, flush=True)


def persisted(query):
    # Consultas de leitura no banco de teste usam dados de cenários deste roteiro.
    source = (
        "import { DatabaseSync } from 'node:sqlite';"
        "const db = new DatabaseSync(process.env.CATRACA_DB, {readOnly:true});"
        "console.log(JSON.stringify(db.prepare(process.argv[1]).all())); db.close();"
    )
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "catraca", "node", "--input-type=module", "-e", source, query],
        check=True, capture_output=True, encoding="utf-8",
    )
    return json.loads(result.stdout)


def seed_check():
    result = persisted("SELECT role, COUNT(*) AS total FROM users GROUP BY role ORDER BY role")
    expected = [{"role": "organizer", "total": 2}, {"role": "participant", "total": 1}]
    assert result == expected, result
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for account in (*ORGANIZERS, SEED_PARTICIPANT):
            page = browser.new_page()
            login(page, account)
            if account in ORGANIZERS:
                assert page.url == BASE + "/organizador", page.url
            else:
                expect(page.get_by_role("link", name="Meus ingressos", exact=True)).to_be_visible()
            page.close()
        browser.close()
    evidence("F01-C3 seed com três contas e login de cada papel", result)


def login(page, credentials):
    page.goto(BASE + "/entrar")
    page.locator('[name="email"]').fill(credentials[0])
    page.locator('[name="password"]').fill(credentials[1])
    page.get_by_role("button", name="Entrar", exact=True).click()
    expect(page.get_by_role("button", name="Sair", exact=True)).to_be_visible()


def api(client, method, path, body=None, key=KEY):
    headers = {} if key is None else {"X-Api-Key": key}
    response = client.fetch(BASE + "/api/partner" + path, method=method, data=body, headers=headers)
    return response.status, response.json()


def payment(end="0001", email="parceiro@example.test"):
    return {"buyerEmail": email, "cardNumber": "400000000000" + end}


def buy(client, event_id, end="0001", email="parceiro@example.test"):
    return api(client, "POST", f"/events/{event_id}/purchases", payment(end, email))


def listing(client):
    status, rows = api(client, "GET", "/events")
    assert status == 200, (status, rows)
    return {row["id"]: row for row in rows}


def ticket(client, ticket_id):
    status, row = api(client, "GET", f"/tickets/{ticket_id}")
    assert status == 200, (status, row)
    assert set(row) == {"ticketId", "eventId", "code", "status", "checkedIn"}, row
    assert type(row["checkedIn"]) is bool, row
    return row


def fields(name, capacity=3, price=100):
    return {"name": name, "startsAt": FUTURE, "venue": "Auditório local", "capacity": capacity, "price": price}


def post(page, route, data=None):
    return page.request.post(BASE + route, form=data or {}, max_redirects=0)


def create(owner, name, capacity=3, price=100, publish=False):
    response = post(owner, "/organizador", fields(name, capacity, price))
    assert response.status == 303, response.text()
    path = response.headers["location"]
    assert re.fullmatch(ROUTE + r"[^/]+", path), path
    owner.goto(BASE + path)
    if publish:
        owner.get_by_role("button", name="Publicar", exact=True).click()
    return path


def row_for(page, path, code):
    page.goto(BASE + path)
    expect(page.locator('input[name="code"]')).to_be_visible()
    page.locator('input[name="code"]').fill(code)
    page.get_by_role("button", name="Validar ingresso", exact=True).click()


def concurrent_round(owner, client, index):
    path = create(owner, f"Rajada Contrato {index} {SUFFIX}", 5, 10, publish=True)
    event_id = path.rsplit("/", 1)[-1]
    barrier = Barrier(30, timeout=10)

    def attempt(worker):
        data = json.dumps(payment(email=f"rodada{index}-{worker}@example.test")).encode()
        request = Request(
            BASE + f"/api/partner/events/{event_id}/purchases",
            data=data, headers={"X-Api-Key": KEY, "Content-Type": "application/json"},
        )
        barrier.wait()
        try:
            with urlopen(request, timeout=10) as response:
                return response.status, json.load(response)
        except HTTPError as response:
            return response.status, json.load(response)

    with ThreadPoolExecutor(max_workers=30) as pool:
        results = list(pool.map(attempt, range(30)))
    counts = Counter(status for status, _ in results)
    assert counts == {202: 5, 409: 25}, results
    assert all(payload == {"error": "sold_out"} for status, payload in results if status == 409)
    occupied = persisted(
        f"SELECT COUNT(*) AS total FROM tickets WHERE event_id = '{event_id}' AND status IN ('pending', 'confirmed')"
    )
    assert occupied == [{"total": 5}] and listing(client)[event_id]["availableSeats"] == 0
    evidence("C03-04", index, dict(counts), "ocupação persistida:", occupied)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        client = playwright.request.new_context()
        a, b, new, seed, visitor = (browser.new_page() for _ in range(5))
        login(a, ORGANIZERS[0])
        login(b, ORGANIZERS[1])
        login(seed, SEED_PARTICIPANT)
        assert a.url == b.url == BASE + "/organizador"
        evidence("F01-C3 login das três contas após reinício")

        new.goto(BASE)
        new.get_by_role("link", name="Criar conta", exact=True).click()
        new.locator('[name="name"]').fill("Conta Avaliadora")
        new.locator('[name="email"]').fill(NEW_ACCOUNT[0])
        new.locator('[name="password"]').fill(NEW_ACCOUNT[1])
        new.get_by_role("button", name="Criar conta", exact=True).click()
        expect(new.get_by_text("Conta Avaliadora", exact=True)).to_be_visible()
        expect(new.get_by_role("link", name="Meus ingressos", exact=True)).to_be_visible()
        new.get_by_role("button", name="Sair", exact=True).click()
        expect(new.get_by_role("link", name="Criar conta", exact=True)).to_be_visible()
        expect(new.get_by_role("link", name="Entrar", exact=True)).to_be_visible()
        login(new, NEW_ACCOUNT)
        expect(new.get_by_text("Conta Avaliadora", exact=True)).to_be_visible()
        registered = persisted("SELECT name, role FROM users WHERE name = 'Conta Avaliadora'")
        assert {"name": "Conta Avaliadora", "role": "participant"} in registered, registered
        evidence("F01-C1/C2 cadastro participante, saída, retorno à mesma identidade e destino de organizador", registered)

        name = f"Contrato Catálogo {SUFFIX}"
        path = create(a, name, capacity=2)
        event_id = path.rsplit("/", 1)[-1]
        draft = persisted(f"SELECT status, starts_at FROM events WHERE id = '{event_id}'")
        assert len(draft) == 1 and draft[0]["status"] == "draft", draft
        assert draft[0]["starts_at"].startswith(FUTURE), draft
        assert event_id not in listing(client)
        visitor.goto(BASE)
        expect(visitor.get_by_role("heading", name=name, exact=True)).to_have_count(0)
        assert buy(client, event_id) == (404, {"error": "event_not_available"})
        assert post(new, "/comprar/" + event_id, {"cardNumber": payment()["cardNumber"]}).status == 404

        invalid_values = (("name", ""), ("venue", ""), ("startsAt", PAST),
                          ("capacity", "1.5"), ("capacity", 0), ("price", 0))
        for field, value in invalid_values:
            data = {**fields(name), field: value}
            assert post(a, "/organizador", data).status == 422, field
            assert post(a, path + "/editar", data).status == 422, field
        a.get_by_role("button", name="Publicar", exact=True).click()
        visitor.reload()
        expect(visitor.get_by_role("heading", name=name, exact=True)).to_be_visible()
        public = listing(client)[event_id]
        expected_keys = {"id", "name", "startsAt", "priceCents", "availableSeats"}
        assert set(public) == expected_keys and public["priceCents"] == 10000 and public["availableSeats"] == 2, public
        evidence("F02-C1/C2 F04-C2 seis entradas inválidas geraram 422 em criação e edição; rascunho, publicação e listagem", public)
        for key in (None, "chave-incorreta"):
            assert api(client, "GET", "/events", key=key) == (401, {"error": "unauthorized"})
            assert api(client, "POST", f"/events/{event_id}/purchases", {}, key) == (401, {"error": "unauthorized"})
            assert api(client, "GET", "/tickets/ausente", key=key) == (401, {"error": "unauthorized"})
        assert api(client, "GET", "/tickets/ausente") == (404, {"error": "ticket_not_found"})
        evidence("F04-C1/C4 chave ausente e inválida em três rotas: seis 401; ingresso inexistente: 404")

        new.goto(BASE)
        card = new.locator("article").filter(has=new.get_by_role("heading", name=name, exact=True))
        before = persisted(f"SELECT COUNT(*) AS total FROM tickets WHERE event_id = '{event_id}'")
        invalid_request = {"buyerEmail": "not-an-email", "cardNumber": payment()["cardNumber"]}
        error_422 = (422, {"error": "invalid_request"})
        assert api(client, "POST", f"/events/{event_id}/purchases", invalid_request) == error_422
        assert api(client, "POST", "/events/ausente/purchases", {"cardNumber": payment()["cardNumber"]}) == error_422
        assert api(client, "POST", "/events/ausente/purchases", payment("123")) == error_422
        assert api(client, "POST", "/events/ausente/purchases", payment()) == (404, {"error": "event_not_available"})
        assert post(new, "/comprar/" + event_id, {"cardNumber": "123"}).status == 422
        assert persisted(f"SELECT COUNT(*) AS total FROM tickets WHERE event_id = '{event_id}'") == before
        evidence("C03-07 F04-C3 entradas inválidas 422 sem inserir ingresso; precedência anterior a 404")
        card.locator('[name="cardNumber"]').fill(payment()["cardNumber"])
        card.get_by_role("button", name="Comprar ingresso").click()
        assert new.url == BASE + "/meus-ingressos"
        item = new.locator("article").filter(has=new.get_by_role("heading", name=name, exact=True))
        expect(item.get_by_text("pendente", exact=True)).to_be_visible()
        web_code = item.locator("code").inner_text()
        assert listing(client)[event_id]["availableSeats"] == 1
        db_tickets = persisted(
            f"SELECT id, code, price_cents, participant_id FROM tickets WHERE event_id = '{event_id}'"
        )
        assert len(db_tickets) == 1 and db_tickets[0]["code"] == web_code and db_tickets[0]["participant_id"]
        web_id = db_tickets[0]["id"]
        assert ticket(client, web_id)["checkedIn"] is False
        assert post(a, path + "/editar", fields(name, 2, 150)).status == 303
        p_status, partner = buy(client, event_id, "0003", NEW_ACCOUNT[0])
        assert p_status == 202 and set(partner) == {"ticketId", "code", "status"} and partner["status"] == "pending", partner
        assert listing(client)[event_id]["availableSeats"] == 0
        assert buy(client, event_id) == (409, {"error": "sold_out"})
        assert post(new, "/comprar/" + event_id, {"cardNumber": payment()["cardNumber"]}).status == 409
        assert ticket(client, partner["ticketId"])["eventId"] == event_id
        deadline = time.monotonic() + 5
        while ticket(client, web_id)["status"] == "pending" and time.monotonic() < deadline:
            time.sleep(.1)
        before_checkin = ticket(client, web_id)
        assert before_checkin["status"] == "confirmed" and before_checkin["checkedIn"] is False, before_checkin
        a.goto(BASE + path)
        before_metrics = {"pending": "1", "confirmed": "1", "available": "0", "revenue": "R$ 100,00",
                          "checkedIn": "0", "refunded": "0"}
        for label, value in before_metrics.items():
            expect(a.locator(f"[data-metric={label}]")).to_have_text(value)
        evidence("F05-C4 painel com dois canais e pagamento pendente", before_metrics)
        row_for(a, path, partner["code"])
        expect(a.get_by_text("Ingresso não confirmado", exact=True).first).to_be_visible()
        assert post(a, path + "/editar", fields(name, 1, 150)).status == 422
        assert post(a, path + "/editar", fields(name, 3, 150)).status == 303
        assert listing(client)[event_id]["availableSeats"] == 1
        db_tickets = persisted(
            f"SELECT code, price_cents, participant_id FROM tickets WHERE event_id = '{event_id}' ORDER BY price_cents"
        )
        assert [row["price_cents"] for row in db_tickets] == [10000, 15000], db_tickets
        assert db_tickets[0]["participant_id"] and db_tickets[1]["participant_id"] is None, db_tickets
        seed.goto(BASE + "/meus-ingressos")
        assert web_code not in seed.locator("main").inner_text()
        new.reload()
        history = new.locator("main").inner_text()
        assert web_code in history and partner["code"] not in history
        other_path = create(b, f"Contrato B {SUFFIX}", 1, 20, publish=True)
        other_event = other_path.rsplit("/", 1)[-1]
        assert post(new, "/comprar/" + other_event, {"cardNumber": payment()["cardNumber"]}).status == 303
        new.reload()
        codes = new.locator("main code").all_inner_texts()
        assert len(codes) == len(set(codes)) == 2, codes
        wrong_event_code = next(code for code in codes if code != web_code)
        row_for(a, path, wrong_event_code)
        expect(a.get_by_text("Ingresso inválido para este evento", exact=True).first).to_be_visible()
        evidence("F02-C2/C3 C03-01/02/05 F04-C3 preços gravados, duas origens na mesma lotação e histórico isolado", db_tickets)

        row_for(a, path, web_code)
        expect(a.get_by_text("Entrada liberada", exact=True).first).to_be_visible()
        checked = ticket(client, web_id)
        assert checked == {**before_checkin, "checkedIn": True}, checked
        row_for(a, path, "")
        expect(a.get_by_text("Ingresso inválido para este evento", exact=True).first).to_be_visible()
        evidence("F04-C4 F05-C2 consulta da vitrine e check-in", before_checkin, checked)

        for actor in (b, seed, visitor):
            if actor is not b:
                no_organizer_area = actor.goto(BASE + "/organizador")
                assert no_organizer_area.status in (401, 403, 404) or actor.url.endswith("/entrar")
            response = actor.goto(BASE + path)
            assert response.status in (401, 403, 404) or actor.url.endswith("/entrar"), (response.status, actor.url)
            assert name not in actor.locator("body").inner_text()
            controls = (("editar", fields("Alteração sem permissão")),
                        ("publicar", {}), ("cancelar", {}), ("check-in", {"code": web_code}))
            for action, form in controls:
                result = post(actor, f"{path}/{action}", form)
                assert result.status in (401, 403, 404) or (
                    result.status == 303 and result.headers["location"] == "/entrar"
                ), (action, result.status)
                assert name not in result.text()
        b.goto(BASE + "/organizador")
        assert name not in b.locator("body").inner_text()
        a.goto(BASE + path)
        expect(a.get_by_role("heading", name=name, exact=True)).to_be_visible()
        evidence("F05-C5 leitura e quatro operações isoladas para B, participante e visitante; A conserva o acesso")

        cancelled_path = create(a, f"Cancelamento Contrato {SUFFIX}", 3, 50, publish=True)
        cancelled_event = cancelled_path.rsplit("/", 1)[-1]
        slow_started = time.monotonic()
        slow_status, slow_ticket = buy(client, cancelled_event, "0003")
        fast_status, fast_ticket = buy(client, cancelled_event, "0001")
        assert slow_status == fast_status == 202
        deadline = time.monotonic() + 5
        while ticket(client, fast_ticket["ticketId"])["status"] == "pending" and time.monotonic() < deadline:
            time.sleep(.1)
        assert ticket(client, fast_ticket["ticketId"])["status"] == "confirmed"
        assert ticket(client, slow_ticket["ticketId"])["status"] == "pending"
        cancelled_at = time.monotonic()
        a.get_by_role("button", name="Cancelar evento", exact=True).click()
        while time.monotonic() - cancelled_at < 10:
            outcomes = (ticket(client, fast_ticket["ticketId"])["status"],
                        ticket(client, slow_ticket["ticketId"])["status"])
            if outcomes == ("refunded", "cancelled"):
                break
            time.sleep(.1)
        else:
            raise AssertionError(f"Transições não se completaram em 10s: {outcomes}")
        if a.locator('input[name="code"]').count():
            row_for(a, cancelled_path, fast_ticket["code"])
            expect(a.get_by_text("Evento cancelado", exact=True).first).to_be_visible()
            row_for(a, cancelled_path, "ZZZZZZZZ")
            expect(a.get_by_text("Ingresso inválido para este evento", exact=True).first).to_be_visible()
        else:
            expect(a.get_by_text("Evento cancelado", exact=True).first).to_be_visible()
        evidence("C03-06 F05-C3 dois ingressos chegaram aos estados terminais em",
                 f"{time.monotonic() - cancelled_at:.2f}s", outcomes)

        time_cases = {}
        for end, outcome in (("0001", "confirmed"), ("0002", "declined"), ("0003", "confirmed"),
                             ("0004", "declined"), ("9999", "declined")):
            timed_path = create(a, f"Gateway {end} {SUFFIX}", 1, 50, publish=True)
            timed_event = timed_path.rsplit("/", 1)[-1]
            started = time.monotonic()
            status, ingress = buy(client, timed_event, end)
            assert status == 202 and ingress["status"] == "pending", ingress
            assert listing(client)[timed_event]["availableSeats"] == 0
            if end == "0004":
                assert post(a, timed_path + "/editar", fields(f"Gateway {end} {SUFFIX}", 1, 75)).status == 303
                assert ticket(client, ingress["ticketId"])["status"] == "pending"
                frozen = persisted(f"SELECT price_cents FROM tickets WHERE event_id = '{timed_event}'")
                assert frozen == [{"price_cents": 5000}] and listing(client)[timed_event]["priceCents"] == 7500
                evidence("C03-02 lotação 1, reserva pendente deixa zero vagas e conserva 5000¢ após edição para 7500¢")
            time_cases[end] = (started, ingress["ticketId"], timed_event, outcome, timed_path, ingress["code"])
        pending_slow_before_lower_bound = set()
        refused_ticket = None
        while time_cases:
            for end, (started, ticket_id, timed_event, outcome, timed_path, code) in list(time_cases.items()):
                row = ticket(client, ticket_id)
                elapsed = time.monotonic() - started
                minimum, maximum = (30, 40) if end in {"0003", "0004"} else (2, 5)
                if row["status"] == "pending":
                    assert elapsed < maximum, (end, elapsed, row)
                    if minimum == 30 and 28 <= elapsed < 30:
                        pending_slow_before_lower_bound.add(end)
                    continue
                assert minimum <= elapsed <= maximum and row["status"] == outcome, (end, elapsed, row)
                available = listing(client)[timed_event]["availableSeats"]
                assert available == int(outcome == "declined"), (end, available, row)
                evidence("C03-03", end, f"{elapsed:.2f}s", outcome, f"vagas={available}")
                if end == "0002":
                    refused_ticket = (timed_path, code)
                del time_cases[end]
            time.sleep(.12)
        assert pending_slow_before_lower_bound == {"0003", "0004"}
        evidence("C03-03 cartões lentos observados pendentes entre 28s e 30s")
        row_for(a, *refused_ticket)
        expect(a.get_by_text("Ingresso não confirmado", exact=True).first).to_be_visible()
        time.sleep(max(0, 45 - (time.monotonic() - slow_started)))
        terminal_at_45 = persisted(
            f"SELECT status, COUNT(*) AS total FROM tickets WHERE event_id = '{cancelled_event}' GROUP BY status"
        )
        assert terminal_at_45 == [{"status": "cancelled", "total": 1}, {"status": "refunded", "total": 1}]
        evidence("C03-06 F05-C3 estados preservados no banco após a resposta simulada", terminal_at_45)

        a.goto(BASE + path)
        expected = {"pending": "0", "confirmed": "2", "checkedIn": "1", "available": "1",
                    "revenue": "R$ 250,00", "refunded": "0"}
        for label, value in expected.items():
            expect(a.locator(f"[data-metric={label}]")).to_have_text(value)
        partner_before = ticket(client, partner["ticketId"])
        assert partner_before["status"] == "confirmed" and partner_before["checkedIn"] is False
        row_for(a, path, partner["code"])
        expect(a.get_by_text("Entrada liberada", exact=True).first).to_be_visible()
        partner_after = ticket(client, partner["ticketId"])
        assert partner_after == {**partner_before, "checkedIn": True}
        row_for(a, path, partner["code"])
        expect(a.get_by_text("Ingresso já utilizado", exact=True).first).to_be_visible()
        expect(a.locator("[data-metric=checkedIn]")).to_have_text("2")
        evidence("F04-C4 F05-C2 check-in do parceiro com API antes e depois", partner_before, partner_after)
        a.get_by_role("button", name="Cancelar evento", exact=True).click()
        final_metrics = {"pending": "0", "confirmed": "0", "checkedIn": "0", "available": "0",
                         "revenue": "R$ 0,00", "refunded": "2"}
        for label, value in final_metrics.items():
            expect(a.locator(f"[data-metric={label}]")).to_have_text(value)
        expect(a.get_by_role("button", name="Publicar", exact=True)).to_have_count(0)
        expect(a.locator(f'form[action="{path}/editar"]')).to_have_count(0)
        assert event_id not in listing(client)
        visitor.goto(BASE)
        expect(visitor.get_by_role("heading", name=name, exact=True)).to_have_count(0)
        assert post(a, path + "/editar", fields(name, 3, 150)).status == 409
        assert post(a, path + "/publicar").status == 409
        assert buy(client, event_id) == (404, {"error": "event_not_available"})
        assert ticket(client, web_id)["status"] == ticket(client, partner["ticketId"])["status"] == "refunded"
        fields_in_db = persisted("SELECT name FROM pragma_table_info('tickets')")
        names = {row["name"] for row in fields_in_db}
        assert names == {"id", "code", "event_id", "participant_id", "buyer_email", "price_cents",
                         "status", "checked_in", "due_at", "approval", "created_at"}, names
        terminal = persisted(f"SELECT status, COUNT(*) AS total FROM tickets WHERE event_id = '{event_id}' GROUP BY status")
        assert terminal == [{"status": "refunded", "total": 2}], terminal
        evidence("F02-C4/C5 C03-07 F05-C1/C4 preço histórico de R$ 250,00; cancelado não edita e não republica",
                 final_metrics, terminal, sorted(names))
        for index in (1, 2):
            concurrent_round(a, client, index)
        browser.close()


if __name__ == "__main__":
    if "--seed-only" in sys.argv:
        seed_check()
    else:
        main()
