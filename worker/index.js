export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const allowedOrigin = env.FRONTEND_ORIGIN || '*'
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    }

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: corsHeaders })
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const response = {
        worker: 'ok',
        deployment: 'vantor-desk-runtime-check-2026-12-20',
        database: 'missing',
        bachs: env.BACHS_API_KEY ? 'configured' : 'missing',
      }
      if (env.DB) {
        try {
          const result = await env.DB.prepare(
            "SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('invoices','payments','payment_events')",
          ).first()
          response.database = Number(result?.count || 0) === 3 ? 'connected' : 'incomplete'
        } catch {
          response.database = 'error'
        }
      }
      const status = response.database === 'connected' && response.bachs === 'configured' ? 200 : 503
      return Response.json(response, { status, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } })
    }

    // Keep API traffic reserved for the server-side Desk implementation.
    // Returning an explicit response prevents the SPA from masking an API
    // deployment/configuration mistake.
    if (url.pathname.startsWith('/api/')) {
      return Response.json(
        { error: 'Desk API is not configured in this deployment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    return env.ASSETS.fetch(request)
  },
}
