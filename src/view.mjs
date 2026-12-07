export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

export const money = cents => new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL',
}).format(cents / 100).replaceAll('\u00a0', ' ')

export const dateLabel = value => new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC',
}).format(new Date(value))

export function page(title, content, user, status = 200) {
  const navigation = user
    ? `<a href="${user.role === 'organizer' ? '/organizador' : '/meus-ingressos'}">${user.role === 'organizer' ? 'Área do organizador' : 'Meus ingressos'}</a>
       <span class="user-name">${escapeHtml(user.name)}</span>
       <form method="post" action="/sair"><button class="quiet">Sair</button></form>`
    : '<a href="/entrar">Entrar</a><a href="/cadastro">Criar conta</a>'
  return new Response(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Catraca</title>
<link rel="stylesheet" href="/assets/style.css">
</head><body>
<header><div class="bar"><a href="/" class="mark">Catraca<span>.</span></a><nav aria-label="Principal">${navigation}</nav></div></header>
<main>${content}</main>
<footer>Catraca · Ingressos para eventos locais</footer>
</body></html>`, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  } })
}

export function errorPage(user, message, status) {
  return page(message, `<section class="panel"><h1>${escapeHtml(message)}</h1><a href="/">Voltar à vitrine</a></section>`, user, status)
}
