import { createPrivateKey, sign } from 'node:crypto';

const required = [
  'APP_STORE_CONNECT_API_KEY_ID',
  'APP_STORE_CONNECT_ISSUER_ID',
  'APP_STORE_CONNECT_API_KEY_P8',
];

for (const name of required) {
  if (!process.env[name]) throw new Error(`Secret GitHub manquant : ${name}`);
}

const base64url = (value) => Buffer.from(value).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const header = base64url(
  JSON.stringify({
    alg: 'ES256',
    kid: process.env.APP_STORE_CONNECT_API_KEY_ID,
    typ: 'JWT',
  }),
);
const payload = base64url(
  JSON.stringify({
    iss: process.env.APP_STORE_CONNECT_ISSUER_ID,
    iat: now,
    exp: now + 600,
    aud: 'appstoreconnect-v1',
  }),
);
const unsignedToken = `${header}.${payload}`;
const signature = sign('sha256', Buffer.from(unsignedToken), {
  key: createPrivateKey(process.env.APP_STORE_CONNECT_API_KEY_P8),
  dsaEncoding: 'ieee-p1363',
}).toString('base64url');
const token = `${unsignedToken}.${signature}`;

async function capabilities(identifier) {
  const url = new URL('https://api.appstoreconnect.apple.com/v1/bundleIds');
  url.searchParams.set('filter[identifier]', identifier);
  url.searchParams.set('include', 'bundleIdCapabilities');
  url.searchParams.set('fields[bundleIds]', 'identifier,bundleIdCapabilities');
  url.searchParams.set('fields[bundleIdCapabilities]', 'capabilityType,settings');

  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await response.json();
  if (!response.ok) {
    const detail = body.errors
      ?.map((error) => error.detail)
      .filter(Boolean)
      .join(' · ');
    throw new Error(
      `Apple a refusé le contrôle de ${identifier} (${response.status})${detail ? ` : ${detail}` : ''}`,
    );
  }
  if (body.data?.length !== 1) {
    const appResponse = await fetch(
      'https://api.appstoreconnect.apple.com/v1/apps/6799259363?fields%5Bapps%5D=bundleId,name',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const appBody = await appResponse.json();
    const publishedIdentifier = appBody.data?.attributes?.bundleId ?? 'indisponible';
    console.warn(
      `Bundle ID de provisioning introuvable : ${identifier}. ` +
        `L’app App Store Connect utilise : ${publishedIdentifier}.`,
    );
    return null;
  }
  return (body.included ?? []).map((item) => item.attributes?.capabilityType).filter(Boolean);
}

for (const identifier of ['com.n0thytvoff.Wattelier', 'com.n0thytvoff.Wattelier.Widgets']) {
  const enabled = await capabilities(identifier);
  if (enabled === null) continue;
  console.log(`${identifier} : ${enabled.join(', ') || 'aucune capacité'}`);
  if (!enabled.includes('APP_GROUPS')) {
    throw new Error(`La capacité App Groups n’est pas activée pour ${identifier}`);
  }
}

console.log('App Groups est activé pour l’app et son extension WidgetKit.');
