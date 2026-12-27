const params = new URLSearchParams(location.search);

export const forcedPreviewState = import.meta.env.DEV && params.get('state');
export const forcedPreviewError = params.has('offline') ? 'offline' : 'game-error';
export const allowsPreviews = params.get('live') !== '0';
export const ignoresEarlierVisits = params.has('fresh');
