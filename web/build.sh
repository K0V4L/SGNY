#!/bin/bash
# Składa jeden plik dist.html: wkleja core.js i panels/*.js
cd "$(dirname "$0")"
python3 - "$@" <<'PY'
import glob
h=open('index.html').read()
core=open('core.js').read()+'\n'+open('market.js').read()+'\n'+open('strategy.js').read()+'\n'+open('value-model.js').read()+'\n'+open('value.js').read()+'\n'+open('live.js').read()+'\n'+open('layout.js').read()+'\n'+open('watch.js').read()
panels='</script>\n<script>'.join(open(f).read() for f in sorted(glob.glob('panels/*.js')))
h=h.replace('<script>/*CORE*/</script>','<script>'+core+'</script>').replace('<script>/*PANELS*/</script>','<script>'+panels+'</script>')
import sys; open(sys.argv[1] if len(sys.argv)>1 else 'dist.html','w').write(h)
PY
