export default {
  async fetch(request, env) {
    const url = new URL(request.url)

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
