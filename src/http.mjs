import { createServer } from 'node:http'

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function redirect(to, headers = {}) {
  return new Response(null, { status: 303, headers: { ...headers, Location: to } })
}

export function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readBody(req) {
  let size = 0
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk)
    if (size <= 32_768) body += chunk
  }
  if (size > 32_768) throw new HttpError(422, 'invalid_request', 'Formulário inválido')
  return body
}

export async function formBody(req) {
  return Object.fromEntries(new URLSearchParams(await readBody(req)))
}

export async function jsonBody(req) {
  const body = await readBody(req)
  try {
    const value = JSON.parse(body)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw new HttpError(422, 'invalid_request')
  }
}

export function createRouter() {
  const routes = []
  return {
    add(method, pattern, handler) {
      routes.push({ method, parts: pattern.split('/'), handler })
    },
    match(method, path) {
      const parts = path.split('/')
      for (const route of routes) {
        if (route.method !== method || route.parts.length !== parts.length) continue
        if (!route.parts.every((part, index) => part.startsWith(':') || part === parts[index])) continue
        const params = Object.fromEntries(route.parts.flatMap((part, index) =>
          part.startsWith(':') ? [[part.slice(1), decodeURIComponent(parts[index])]] : []))
        return { params, handler: route.handler }
      }
      return undefined
    },
  }
}

export function serve(router, authenticate, errorPage) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const partner = url.pathname.startsWith('/api/partner/')
    let user
    let response
    try {
      const route = router.match(req.method, url.pathname)
      if (!route) throw new HttpError(404, 'not_found', 'Página não encontrada')
      if (!partner) user = authenticate(req)
      response = await route.handler({ req, url, user, params: route.params })
    } catch (error) {
      const known = error instanceof HttpError
      if (!known) console.error(error)
      const status = known ? error.status : 500
      response = partner
        ? json({ error: known ? error.code : 'internal_error' }, status)
        : errorPage(user, known ? error.message : 'Ocorreu um erro ao carregar esta página', status)
    }
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
}
