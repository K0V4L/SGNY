// Model wyceny value investing — kod jest w web/value-model.js (wspólny ze stroną); w paczce aplikacji kopia w app/value-model.js.
const path = require('path');
let M; try { M = require(path.join(__dirname, '..', 'app', 'value-model.js')); } catch { M = require('../../web/value-model.js'); }
module.exports = M;
