// Range controls retain an accessible exact-value entry without a second permanent field.
export function editable_slider(input,button,{getValue,commit}) {
    const popup=document.createElement('div'),exact=document.createElement('input'),error=document.createElement('p');
    popup.className='slider-editor';popup.hidden=true;popup.id=input.id+'Editor';
    exact.type='number';exact.id=input.id+'Exact';exact.setAttribute('aria-label',button.getAttribute('aria-label'));error.className='form-error';error.setAttribute('role','alert');
    popup.append(exact,error);input.parentElement.append(popup);button.setAttribute('aria-controls',popup.id);button.setAttribute('aria-expanded','false');
    let open=false;
    function close(cancel=false,focus=false) {
        if(!open)return true;
        if(!cancel){
            if(exact.value===''||!exact.checkValidity()){error.textContent=exact.validationMessage||'Enter a value.';return false;}
            try{commit(Number(exact.value));}catch(e){error.textContent=e.message;return false;}
        }
        open=false;popup.hidden=true;button.setAttribute('aria-expanded','false');error.textContent='';if(focus)button.focus({preventScroll:true});return true;
    }
    button.addEventListener('click',()=>{
        if(open){close(false,true);return;}
        exact.min=input.min;exact.max=input.dataset.unbounded==='true'?'':input.max;exact.step=input.dataset.integer==='true'?'1':'any';exact.value=getValue();error.textContent='';popup.hidden=false;open=true;button.setAttribute('aria-expanded','true');exact.focus();exact.select();
    });
    exact.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();event.stopPropagation();close(event.key==='Escape',true);}});
    exact.addEventListener('blur',()=>{if(open)close();});
    const outside = event => { if (open && !popup.contains(event.target) && event.target !== button) close(); };
    document.addEventListener('pointerdown', outside);
    return { close, dispose: () => document.removeEventListener('pointerdown', outside) };
}
