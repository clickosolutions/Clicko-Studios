// Bound both headers and body. Cancellation is not an instruction to start local speech.
export async function voiceAudio(text:string,voice:string,controller:AbortController,
  transport:typeof fetch=fetch, deadlineMs=25000) {
  const timeout=setTimeout(()=>controller.abort(new Error('KLIC_TTS_TIMEOUT')),deadlineMs);
  try {
    const response=await transport('/api/klic/voice/synthesize',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text,voice}),signal:controller.signal
    });
    if(!response.ok)throw Error('KLIC_TTS_HTTP_'+response.status);
    const blob=await response.blob();
    controller.signal.throwIfAborted();
    if(!blob.size)throw Error('KLIC_TTS_EMPTY_AUDIO');
    return blob;
  } catch(error) {
    controller.signal.throwIfAborted();
    throw error;
  } finally { clearTimeout(timeout); }
}

export function captureError(error:unknown) {
  const name=error instanceof Error ? error.name : '';
  if(name==='NotAllowedError'||name==='SecurityError')return 'Permita o acesso ao microfone para conversar com a KLIC.';
  if(name==='NotFoundError')return 'Conecte um microfone e tente novamente.';
  if(name==='NotReadableError')return 'O microfone está ocupado ou indisponível. Feche outros aplicativos e tente novamente.';
  if(error instanceof Error && error.message==='unsupported')return 'Este navegador não grava em WebM ou Ogg. Use outro navegador ou continue por texto.';
  return 'Não foi possível iniciar o microfone.';
}
