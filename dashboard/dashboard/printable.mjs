// Página simples de um relatório, para ler ou guardar em PDF pelo browser. Aceita só o que os nossos relatórios escrevem.
const escape=s=>s.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const inline=s=>escape(s).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
export function printable(text){
  const lines=String(text).split('\n'),out=[];
  let list=false;
  for(const line of lines){
    const item=/^( *)- /.exec(line);
    if(list&&!item){out.push('</ul>');list=false;}
    if(item){if(!list){out.push('<ul>');list=true;}out.push((item[1]?'<li class="sub">':'<li>')+inline(line.slice(item[0].length))+'</li>');}
    else if(line.startsWith('# '))out.push('<h1>'+inline(line.slice(2))+'</h1>');
    else if(/^##+ /.test(line))out.push('<h2>'+inline(line.replace(/^#+ /,''))+'</h2>');
    else if(line.trim())out.push('<p>'+inline(line)+'</p>');
  }
  if(list)out.push('</ul>');
  const title=escape(lines[0].replace(/^# /,''));
  return `<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0 auto;max-width:720px;padding:32px 20px;font:12pt/1.5 system-ui,sans-serif;color:#1b1a22;background:#fff}h1{font-size:20pt;line-height:1.2}h2{font-size:13pt;margin:22px 0 6px;break-after:avoid}ul{margin:0;padding-left:20px}li.sub{margin-left:20px}li{break-inside:avoid;overflow-wrap:anywhere}.dica{color:#5c5866;font-size:10.5pt}@media print{body{padding:0}.dica{display:none}}</style>
<p class="dica"><a href="/">Voltar ao AEGIS</a> · Para guardar em PDF, usa Imprimir no browser e escolhe Guardar como PDF.</p>
${out.join('\n')}</html>`;
}
