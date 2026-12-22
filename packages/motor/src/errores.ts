/** Error esperable del negocio: su mensaje se le puede mostrar a la persona. */
export class ErrorTurnos extends Error {
  readonly codigo: string;
  readonly estado: 400 | 401 | 403 | 404 | 409 | 410 | 429;

  constructor(codigo: string, mensaje: string, estado: ErrorTurnos['estado'] = 409) {
    super(mensaje);
    this.codigo = codigo;
    this.estado = estado;
  }
}
