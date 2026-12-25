import React from 'react';

export function AcceptTeamInvite(){
  const [token]=React.useState(()=>new URLSearchParams(location.hash.slice(1)).get('token'));
  const [busy,setBusy]=React.useState(false);
  const [done,setDone]=React.useState(false);
  const [notice,setNotice]=React.useState('');
  React.useEffect(()=>{history.replaceState({},'',location.pathname);},[]);
  async function accept(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!token)return;
    const form=event.currentTarget;
    const password=new FormData(form).get('password');
    setBusy(true);
    try{
      const response=await fetch('/api/governance/invites/accept',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({token,password})});
      const data=await response.json();
      if(!response.ok || !data.user?.id){
        setNotice(response.status<500 && data.error || 'Não foi possível aceitar o convite.');return;
      }
      form.reset();setDone(true);setNotice('Convite aceito. Acesse a Clicko com sua conta.');
    }catch{setNotice('Não foi possível confirmar o aceite. Verifique sua conexão.');}
    finally{setBusy(false);}
  }
  return <main className="mx-auto max-w-md p-8">
    <h1 className="text-2xl font-semibold">Convite para a equipe</h1>
    {!token && <p role="alert">Abra o link completo recebido por e-mail.</p>}
    {token && !done && <form onSubmit={accept} className="my-6 grid gap-4">
      <label>Informe a senha da conta existente ou crie uma senha se ainda não tiver conta.
        <input name="password" required minLength={8} maxLength={128} type="password" autoComplete="current-password" className="mt-2 w-full rounded-lg border bg-transparent p-3"/>
      </label>
      <button disabled={busy} className="rounded-lg bg-[#FF7F50] p-3 text-black">{busy?'Confirmando…':'Aceitar convite'}</button>
    </form>}
    <p role="status">{notice}</p><a href="/login" className="underline">Entrar</a>
  </main>;
}
