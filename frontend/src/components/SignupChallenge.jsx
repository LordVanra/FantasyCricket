import React, {useEffect,useRef,useState} from 'react';
export default function SignupChallenge({siteKey,onToken}) {
 const host=useRef(null),[error,setError]=useState('');
 useEffect(()=>{
  let widget,cancelled=false;
  onToken('');
  const ready=()=>{if(cancelled || !window.turnstile || !host.current)return;
   widget=window.turnstile.render(host.current,{sitekey:siteKey,action:'signup',theme:'auto',callback:onToken,'expired-callback':()=>onToken(''),'error-callback':()=>{onToken('');setError('Verification failed. Reload the page to retry.');}});
  };
  let script=document.getElementById('turnstile-script');
  const failed=()=>setError('Verification could not load. Check your connection and reload.');
  if(window.turnstile)ready();
  else {
   if(!script){script=document.createElement('script');script.id='turnstile-script';script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;document.head.appendChild(script);}
   script.addEventListener('load',ready);script.addEventListener('error',failed);
  }
  return()=>{cancelled=true;script?.removeEventListener('load',ready);script?.removeEventListener('error',failed);if(widget!==undefined)window.turnstile?.remove(widget);onToken('');};
 },[siteKey,onToken]);
 return <div><div ref={host}/>{error && <p role="alert">{error}</p>}</div>;
}
