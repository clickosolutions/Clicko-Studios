import assert from 'node:assert/strict';
import {processAttachments} from '../server/klic/attachmentProcessing.ts';

function pdf(text){
  const stream=`BT /F1 12 Tf 50 750 Td (${text}) Tj ET`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let output='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(output));output+=`${i+1} 0 obj\n${o}\nendobj\n`;});const xref=Buffer.byteLength(output);output+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;return Buffer.from(output);
}

function file(name,type,data) {
  const bytes=Buffer.from(data);
  return {name,type,size:bytes.length,dataUrl:'data:'+type+';base64,'+bytes.toString('base64')};
}

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const batch=[file('a.png','image/png',png),file('b.csv','text/csv','Nome,Total\nMarca,42'),
  file('c.txt','text/plain','Ação'),file('d.pdf','application/pdf',pdf('Controle 1234'))];
for(const env of ['test','production']){
  process.env.NODE_ENV=env;
  for(let i=0;i<3;i++){
    const start=performance.now();
    const result=await processAttachments(batch,new AbortController().signal);
    assert.equal(result.length,4);
    assert.equal(result[0].name,'a.png');
    assert.match(result[1].text,/42/);
    assert.equal(result[2].text,'Ação');
    assert.match(result[3].text,/1234/);
    console.log('PASS',env,i+1,Math.round(performance.now()-start),'ms');
  }
}
