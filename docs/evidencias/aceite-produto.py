from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json
import re
import sys
import time
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

base = sys.argv[1]
assert base.startswith(('http://127.0.0.1:', 'http://localhost:'))
key = 'catraca-demo-partner-2026'
suffix = uuid4().hex[:6]
future = (datetime.now(timezone.utc) + timedelta(days=30)).strftime('%Y-%m-%dT19:30')
past = (datetime.now(timezone.utc) - timedelta(days=1)).strftime('%Y-%m-%dT19:30')
org_a = ('organizador.a@catraca.test', 'CatracaDemo-A1')
org_b = ('organizador.b@catraca.test', 'CatracaDemo-B1')
seed_person = ('participante@catraca.test', 'CatracaDemo-P1')


def call(path, data=None, partner_key=key):
    headers = {'Content-Type': 'application/json'}
    if partner_key is not None:
        headers['X-Api-Key'] = partner_key
    payload = None if data is None else json.dumps(data).encode()
    try:
        with urlopen(Request(base + path, data=payload, headers=headers), timeout=10) as response:
            return response.status, json.load(response)
    except HTTPError as response:
        return response.status, json.load(response)


def events():
    status, rows = call('/api/partner/events')
    assert status == 200
    for row in rows:
        assert set(row) == {'id', 'name', 'startsAt', 'priceCents', 'availableSeats'}
    return {row['id']: row for row in rows}


def purchase_path(event):
    return f'/api/partner/events/{event}/purchases'


def buy(event, last='0001', address='partner@example.test'):
    return call(purchase_path(event), {'buyerEmail': address, 'cardNumber': '400000000000' + last})


def ticket(ticket_id):
    status, row = call(f'/api/partner/tickets/{ticket_id}')
    assert status == 200 and set(row) == {'ticketId', 'code', 'eventId', 'status', 'checkedIn'}
    assert type(row['checkedIn']) is bool
    return row


def wait_ticket(ticket_id, wanted, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        row = ticket(ticket_id)
        if row['status'] == wanted:
            return row
        time.sleep(.12)
    raise AssertionError(f'{ticket_id} não chegou a {wanted}: {ticket(ticket_id)}')


def login(page, account):
    page.goto(base + '/entrar')
    page.locator('input[name=email]').fill(account[0])
    page.locator('input[name=password]').fill(account[1])
    page.get_by_role('button', name='Entrar', exact=True).click()
    expect(page.get_by_role('button', name='Sair', exact=True)).to_be_visible()


def event_form(page, route, name, capacity, price, start):
    form = page.locator(f'form[action="{route}"]')
    form.locator('[name=name]').fill(name)
    form.locator('[name=startsAt]').fill(start)
    form.locator('[name=venue]').fill('Sala da Comunidade')
    form.locator('[name=capacity]').fill(str(capacity))
    form.locator('[name=price]').fill(str(price))
    form.get_by_role('button').click()


def create(page, name, capacity, price, publish=False):
    page.goto(base + '/organizador')
    event_form(page, '/organizador', name, capacity, price, future)
    page.wait_for_url(re.compile(r'/organizador/eventos/[^/?]+$'))
    event_id = page.url.rsplit('/', 1)[-1]
    if publish:
        page.get_by_role('button', name='Publicar', exact=True).click()
        assert event_id in events()
    return event_id


def check_in(page, code, message):
    page.locator('input[name=code]').fill(code)
    page.get_by_role('button', name='Validar ingresso', exact=True).click()
    expect(page.get_by_text(message, exact=True).first).to_be_visible()


def metrics(page, values):
    page.reload()
    for name, value in values.items():
        expect(page.locator(f'[data-metric={name}]')).to_have_text(str(value))


def log(message):
    print(message, flush=True)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    a, b, person, visitor, seed_user = (browser.new_page() for _ in range(5))
    login(a, org_a)
    login(b, org_b)
    login(seed_user, seed_person)
    name = f'Oficina de Cerâmica {suffix}'
    e1 = create(a, name, 2, 100)
    e1_url = a.url
    assert e1 not in events()
    visitor.goto(base)
    expect(visitor.get_by_role('heading', name=name)).to_have_count(0)

    a.goto(base + '/organizador')
    event_form(a, '/organizador', 'Data passada', 1, 10, past)
    expect(a.get_by_text('A data de início deve estar no futuro', exact=True).first).to_be_visible()
    a.goto(e1_url)
    a.get_by_role('button', name='Publicar', exact=True).click()
    assert events()[e1]['availableSeats'] == 2 and events()[e1]['priceCents'] == 10000
    log('R01/R02: rascunho oculto, data passada rejeitada e publicação nos dois canais')

    person.goto(base + '/cadastro')
    person.locator('input[name=name]').fill('Pessoa do Aceite')
    person.locator('input[name=email]').fill(f'visitante-{suffix}@example.test')
    person.locator('input[name=password]').fill('PessoaDemo-123')
    person.locator('form[action="/cadastro"] button').click()
    card = person.locator('article').filter(has=person.get_by_role('heading', name=name))
    card.locator('input[name=cardNumber]').fill('4000000000000001')
    checkout = time.monotonic()
    card.get_by_role('button', name='Comprar ingresso').click()
    person.wait_for_url('**/meus-ingressos')
    expect(person.get_by_text('pendente', exact=False).first).to_be_visible()
    while time.monotonic() - checkout < 5:
        person.reload()
        if person.get_by_text('confirmado', exact=True).count():
            break
        time.sleep(.15)
    else:
        raise AssertionError('Compra da vitrine não confirmou em cinco segundos')
    expect(person.get_by_text(name, exact=True).first).to_be_visible()
    c1 = person.locator('main code').first.inner_text()
    assert c1
    log('R06/R08/R09: cadastro e compra UI, pendente → confirmado em até 5 s, código no histórico')

    slow_decline = time.monotonic()
    status, t2 = buy(e1, '0004')
    assert status == 202 and set(t2) == {'ticketId', 'code', 'status'} and t2['status'] == 'pending'
    assert events()[e1]['availableSeats'] == 0
    assert buy(e1) == (409, {'error': 'sold_out'})
    person.goto(base)
    expect(person.get_by_text('Ingressos esgotados', exact=True)).to_be_visible()
    assert ticket(t2['ticketId'])['status'] == 'pending'
    wait_ticket(t2['ticketId'], 'declined', 43)
    elapsed = time.monotonic() - slow_decline
    assert 30 <= elapsed <= 40 and events()[e1]['availableSeats'] == 1, elapsed
    status, t3 = buy(e1)
    assert status == 202
    wait_ticket(t3['ticketId'], 'confirmed')
    log('R05/R07/R08: pendente bloqueou vaga, 409 e esgotado na vitrine; recusa lenta liberou assento')

    a.goto(e1_url)
    edit = f'/organizador/eventos/{e1}/editar'
    event_form(a, edit, name, 1, 100, future)
    expect(a.get_by_text('A lotação não pode ser menor que as vagas ocupadas', exact=True).first).to_be_visible()
    event_form(a, edit, name, 3, 150, future)
    assert events()[e1]['priceCents'] == 15000
    status, t4 = buy(e1)
    assert status == 202
    wait_ticket(t4['ticketId'], 'confirmed')
    metrics(a, {'confirmed': 3, 'pending': 0, 'checkedIn': 0, 'available': 0, 'revenue': 'R$ 350,00', 'refunded': 0})
    check_in(a, c1, 'Entrada liberada')
    check_in(a, c1, 'Ingresso já utilizado')
    check_in(a, t2['code'], 'Ingresso não confirmado')
    check_in(a, 'ZZZZZZZZ', 'Ingresso inválido para este evento')
    metrics(a, {'checkedIn': 1})
    log('R03/R10/R12: lotação editada, receita histórica de R$ 350,00 e check-in sem duplicar')

    b.goto(base + '/organizador')
    expect(b.get_by_text(name, exact=True)).to_have_count(0)
    for other in (b, person, visitor, seed_user):
        other.goto(e1_url)
        assert name not in other.locator('body').inner_text()
    e2 = create(b, f'Encontro {suffix}', 1, 20, publish=True)
    status, other_ticket = buy(e2)
    assert status == 202
    wait_ticket(other_ticket['ticketId'], 'confirmed')
    a.goto(e1_url)
    check_in(a, other_ticket['code'], 'Ingresso inválido para este evento')
    person.goto(base + '/meus-ingressos')
    assert other_ticket['code'] not in person.locator('main').inner_text()
    log('R13: proprietário, organizador B, visitante e participantes isolados por URL e histórico')

    e3 = create(a, f'Show {suffix}', 5, 50, publish=True)
    e3_url = a.url
    start_cancel = time.monotonic()
    assert (result := buy(e3, '0003'))[0] == 202
    t5 = result[1]
    assert (result := buy(e3))[0] == 202
    t6 = result[1]
    wait_ticket(t6['ticketId'], 'confirmed')
    assert time.monotonic() - start_cancel < 30
    a.get_by_role('button', name='Cancelar evento', exact=True).click()
    expect(a.get_by_text('Evento cancelado', exact=True).first).to_be_visible()
    assert e3 not in events()
    visitor.goto(base)
    expect(visitor.get_by_role('heading', name=f'Show {suffix}')).to_have_count(0)
    assert buy(e3) == (404, {'error': 'event_not_available'})
    wait_ticket(t6['ticketId'], 'refunded', 10)
    wait_ticket(t5['ticketId'], 'cancelled', 10)
    expect(a.locator(f'form[action="/organizador/eventos/{e3}/editar"]')).to_have_count(0)
    metrics(a, {'confirmed': 0, 'pending': 0, 'checkedIn': 0, 'available': 0, 'revenue': 'R$ 0,00', 'refunded': 1})
    log('R11/R12: cancelamento bloqueou compra, cancelou pendente, estornou confirmado e zerou painel')

    for index in (4, 5):
        event = create(a, f'Concorrência {index} {suffix}', 5, 10, publish=True)
        with ThreadPoolExecutor(max_workers=30) as runner:
            results = list(runner.map(lambda i: buy(event, address=f'carga{i}@example.test'), range(30)))
        assert sum(status == 202 for status, _ in results) == 5, results
        assert sum((status, body) == (409, {'error': 'sold_out'}) for status, body in results) == 25
        for status, payload in results:
            if status == 202:
                wait_ticket(payload['ticketId'], 'confirmed', 10)
        metrics(a, {'confirmed': 5, 'available': 0})
        log(f'R07: rodada {index - 3} teve 5 HTTP 202 e 25 HTTP 409')

    bad = {'buyerEmail': 'partner@example.test', 'cardNumber': '123'}
    good = {**bad, 'cardNumber': '4000000000000001'}
    for path, body in [('/api/partner/events', None), (purchase_path(e1), good), ('/api/partner/tickets/' + t2['ticketId'], None)]:
        for wrong_key in (None, 'demo-incorreta'):
            assert call(path, body, wrong_key) == (401, {'error': 'unauthorized'})
    assert call(purchase_path('inexistente'), bad) == (422, {'error': 'invalid_request'})
    assert call(purchase_path('inexistente'), good) == (404, {'error': 'event_not_available'})
    assert call('/api/partner/tickets/inexistente') == (404, {'error': 'ticket_not_found'})
    log('API: chave, campos, tipos e precedência dos erros conferidos')

    time.sleep(max(0, 45 - (time.monotonic() - start_cancel)))
    assert ticket(t5['ticketId'])['status'] == 'cancelled'
    assert ticket(t6['ticketId'])['status'] == 'refunded'
    a.goto(e3_url)
    expect(a.get_by_text('Evento cancelado', exact=True).first).to_be_visible()
    log('R11: ambos estados preservados depois da janela do gateway lento')
    browser.close()
