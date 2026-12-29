// Le pone a un entorno de prueba el cuadro de respuesta del chat, como lo arma renderer/core/chat.js.
const Cuadro = require('../../renderer/chat/cuadro-respuesta.js');
module.exports = function ponerCuadro(sb, piezas = {}) {
  sb.NodoCuadroRespuesta = Cuadro;
  sb.NodoCuadro = Cuadro.crear({ doc: sb.document, achicar: async (f) => f.dato, subir: async () => null, ...piezas });
  if (!sb.NodoChatMetrics) sb.NodoChatMetrics = require('../../renderer/chat/metrics.js');
  return sb.NodoCuadro;
};
