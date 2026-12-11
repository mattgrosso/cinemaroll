// The app's own build, plus one thing: any options-API component can have its
// computeds and data replaced from window.__pv[<component name>] (set by the
// test page before load), so every notice can be shown without real data.
import base from '/Users/mjg/code/cinemaroll/vite.config.mjs';
const TAIL = `
;(function(){ try { const pv = (window.__pv || {})['__NAME__']; if (!pv) return;
  __pvc.computed = __pvc.computed || {};
  for (const k in (pv.computed || {})) __pvc.computed[k] = () => pv.computed[k];
  if (pv.data) { const d = __pvc.data; __pvc.data = function () { return Object.assign(d ? d.call(this) : {}, pv.data); }; }
} catch (e) { console.log('pv', e); } })();
export default __pvc;
`;
const pv = { name: 'pv', enforce: 'pre', transform (code, id) {
  if (!/src\/components\/[A-Za-z]+\.vue$/.test(id)) return null;
  if (!/\nexport default \{\n/.test(code) || !/\n<\/script>/.test(code)) return null;
  const out = code.replace('\nexport default {\n', '\nconst __pvc = {\n');
  const at = out.lastIndexOf('\n</script>');
  return out.slice(0, at) + TAIL.replace('__NAME__', id.split('/').pop().replace('.vue', '')) + out.slice(at);
} };
export default async (env) => { const c = typeof base === 'function' ? await base(env) : base; return { ...c, root: '/Users/mjg/code/cinemaroll', plugins: [pv, ...(c.plugins || [])] }; };
