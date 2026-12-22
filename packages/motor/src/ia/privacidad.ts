/**
 * Saca los datos que identifican a la persona antes de mandar un texto a un
 * proveedor externo. El modelo no los necesita: la identidad sale de la sesión.
 */
export function anonimizar(texto: string, nombre: string): string {
  let r = texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[EMAIL]')
    // Documentos, teléfonos y números de afiliado: 7 dígitos o más, con o sin separadores.
    // Las fechas como 2027-01-05 se conservan.
    .replace(/\+?\(?\d(?:[\s().-]{0,2}\d){6,}/g, (n) => (/^\d{4}-\d{2}-\d{2}$/.test(n) ? n : '[NÚMERO]'));
  const partes = nombre.split(/\s+/).filter((p) => p.length > 2);
  for (const p of [nombre, ...partes]) {
    r = r.replace(new RegExp(`(?<!\\p{L})${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'giu'), '[NOMBRE]');
  }
  return r;
}
