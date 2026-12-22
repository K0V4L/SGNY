#!/bin/bash
# Składa jeden plik dist.html: wkleja core.js i panels/*.js
cd "$(dirname "$0")"
python3 - "$@" <<'PY'
import glob
h=open('index.html').read()
core=open('core.js').read()+'\n'+open('market.js').read()+'\n'+open('strategy.js').read()+'\n'+open('value-model.js').read()+'\n'+open('value.js').read()+'\n'+open('live.js').read()+'\n'+open('layout.js').read()+'\n'+open('watch.js').read()
panels='</script>\n<script>'.join(open(f).read() for f in sorted(glob.glob('panels/*.js')))
h=h.replace('<script>/*CORE*/</script>','<script>'+core+'</script>').replace('<script>/*PANELS*/</script>','<script>'+panels+'</script>')
# Content-Security-Policy: działają tylko skrypty wklejone przy budowie (sumy SHA-256), a strona nie może nic wysłać do sieci
import re,hashlib,base64
sha=' '.join("'sha256-"+base64.b64encode(hashlib.sha256(x.encode()).digest()).decode()+"'" for x in re.findall(r'<script>(.*?)</script>',h,re.S))
csp="default-src 'none'; script-src "+sha+"; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"
h=h.replace('<meta charset="utf-8">','<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="'+csp+'">',1)
import sys; open(sys.argv[1] if len(sys.argv)>1 else 'dist.html','w').write(h)
PY
