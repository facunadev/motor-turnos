import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Firma datos con HMAC-SHA256: cualquiera puede leerlos, nadie puede alterarlos. */
export function firmar(uso: string, datos: object, venceEn: Date, secreto: string): string {
  const cuerpo = Buffer.from(JSON.stringify({ ...datos, exp: venceEn.getTime() })).toString('base64url');
  return `${cuerpo}.${hmac(uso, cuerpo, secreto)}`;
}

/** Devuelve los datos solo si la firma es válida y no venció. */
export function verificar<T>(uso: string, token: string, secreto: string, ahora: Date): { datos: T; vencido: boolean } | null {
  const [cuerpo, firma, ...resto] = token.split('.');
  if (!cuerpo || !firma || resto.length > 0) return null;
  const a = Buffer.from(firma);
  const b = Buffer.from(hmac(uso, cuerpo, secreto));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
  return { datos, vencido: datos.exp <= ahora.getTime() };
}

// El "uso" impide que un enlace de oferta sirva como sesión, o al revés.
function hmac(uso: string, cuerpo: string, secreto: string): string {
  return createHmac('sha256', secreto).update(`${uso}\n${cuerpo}`).digest('base64url');
}

function derivar(pin: string, sal: string): Promise<Buffer> {
  return new Promise((ok, mal) => scrypt(pin, sal, 32, (e, clave) => (e ? mal(e) : ok(clave))));
}

export async function hashearPin(pin: string): Promise<string> {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${(await derivar(pin, sal)).toString('hex')}`;
}

export async function pinCorrecto(pin: string, guardado: string): Promise<boolean> {
  const [sal, hash] = guardado.split(':') as [string, string];
  return timingSafeEqual(await derivar(pin, sal), Buffer.from(hash, 'hex'));
}
