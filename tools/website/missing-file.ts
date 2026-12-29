interface Site {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const answerForMissingFile = {
  async fetch(request: Request, { ASSETS }: Site): Promise<Response> {
    const found = await ASSETS.fetch(request);
    if (found.status !== 404) return found;
    const missing = new Response(found.body, found);
    missing.headers.set('Cache-Control', 'no-store');
    return missing;
  },
};

export default answerForMissingFile;
