// Reveal on scroll, staggered within each section
const io=new IntersectionObserver((es)=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.18});
document.querySelectorAll('section').forEach(sec=>sec.querySelectorAll('.rv').forEach((el,i)=>{el.style.transitionDelay=(i%6)*90+'ms'}));
document.querySelectorAll('.rv,.sign,.photo').forEach(el=>io.observe(el));
// Count-up numbers
const cio=new IntersectionObserver((es)=>es.forEach(e=>{if(!e.isIntersecting)return;cio.unobserve(e.target);const el=e.target,to=+el.dataset.count,t0=performance.now(),d=1400;
 (function f(t){const k=Math.min(1,(t-t0)/d),v=Math.round(to*(1-Math.pow(1-k,3)));el.textContent=v+(el.dataset.suffix||'');if(k<1)requestAnimationFrame(f)})(t0)}),{threshold:.6});
document.querySelectorAll('[data-count]').forEach(el=>cio.observe(el));
// Gentle tilt on photos
if(matchMedia('(pointer:fine)').matches&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 document.querySelectorAll('.photo').forEach(p=>{p.addEventListener('pointermove',e=>{const r=p.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;p.style.transform=`perspective(900px) rotateY(${x*6}deg) rotateX(${-y*6}deg)`});p.addEventListener('pointerleave',()=>p.style.transform='')})}
// Header: shadow on scroll, mobile menu
const top_=document.getElementById('top'),bg=document.getElementById('burger');
addEventListener('scroll',()=>top_&&top_.classList.toggle('scrolled',scrollY>10),{passive:true});
bg&&bg.addEventListener('click',()=>{const o=top_.classList.toggle('open');bg.setAttribute('aria-expanded',o);document.body.style.overflow=o?'hidden':''});
