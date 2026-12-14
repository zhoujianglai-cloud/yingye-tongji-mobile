const theme=matchMedia("(prefers-color-scheme: dark)");
const GLASS={backgroundImage:"/sunrise36.png",
 radius:28,refraction:34,blur:4,highlight:.9,dispersion:1.5,transparency:.96,feather:2,rim:38,follow:12,
 get colors(){return theme.matches?
 {night:"#080f29",ocean:"#123e75",jade:"#38b8bc",violet:"#352272",coral:"#9561db",peach:"#ee89a1"}:
 {night:"#e6f6ff",ocean:"#85baff",jade:"#7ef4df",violet:"#8077f6",coral:"#ffbcda",peach:"#fff1cb"}}
};// 液态玻璃：将底层画面作为一张纹理，按每块卡片的位置重新采样。
// 卡片内部的表单、按钮和文字由浏览器正常渲染，不参与折射。
(() => {
  const scene = document.querySelector("#scene");
  let lens = document.querySelector("#lenses");
  const background = scene.getContext("2d");
  document.documentElement.style.setProperty("--radius", GLASS.radius + "px");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: -10000, y: -10000 };
  let pending = false; theme.addEventListener("change",()=>{size.dpr=0;schedule()});
  let size = { width: 0, height: 0, dpr: 0 };
  let image;
  if (GLASS.backgroundImage) {
    image = new Image();
    image.onload = () => { size.dpr = 0; schedule(); };
    image.src = GLASS.backgroundImage;
  }

  const controls=document.createElement("details");
  controls.id="wallpaper";
  controls.innerHTML=`<summary><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="3" width="20" height="18" rx="5"/><circle cx="8" cy="9" r="2"/><path d="m3 18 5-5 4 3 5-6 5 6"/></svg>背景设置</summary>
  <section aria-label="背景设置">
  <div><label for="wall-title">页面主标题</label><button type="button" id="title-reset">恢复原标题</button></div>
  <input type="text" id="wall-title" placeholder="两份流水 | 一键合并" autocomplete="off">
  <div class="wall-heading"><strong>页面背景</strong><button type="button" id="wall-close">完成</button></div>
  <input type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif" id="wall-file">
  <button type="button" id="wall-pick">从本机选择图片</button>
  <div><label for="wall-blur">模糊度</label><output for="wall-blur"></output></div>
  <input type="range" id="wall-blur" min="0" max="50" step="1">
  <div><small role="status">仅保存在此浏览器</small><button type="button" id="wall-reset">恢复默认背景</button></div>
  </section>`;
  document.body.append(controls);
  const find=q=>controls.querySelector(q), slider=find("input[type=range]"),file=find("#wall-file"),status=find("small");
  let custom=null,blurPx=null,revision=0;
  const autoBlur=()=>25;
  function refresh(){
    slider.value=blurPx??autoBlur();
    find("output").textContent=(slider.value*2)+"%";
    document.documentElement.classList.toggle("custom-wall",!!(custom||image));
    size.dpr=0;schedule();
  }
  const close=()=>{controls.open=false;find("summary").focus()};
  find("#wall-close").onclick=close;
  document.addEventListener("keydown",e=>{if(controls.open&&e.key==="Escape")close()});
  document.addEventListener("pointerdown",e=>{if(!controls.contains(e.target))controls.open=false});
  find("#wall-pick").onclick=()=>file.click();
  const db=new Promise((resolve,reject)=>{
    const request=indexedDB.open("revenue-wallpaper",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("settings");
    request.onsuccess=()=>resolve(request.result);
    request.onerror=reject;
  });
  async function storage(write,blob){
    const tx=(await db).transaction("settings",write?"readwrite":"readonly"),s=tx.objectStore("settings");
    const req=write?(blob?s.put(blob,"photo"):s.delete("photo")):s.get("photo");
    return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(req.result);tx.onabort=reject});
  }
  const temporary=()=>status.textContent="未能保存，仅本次有效";
  const titleField=find("#wall-title"),defaultTitle="两份流水 | 一键合并";
  titleField.value=defaultTitle;
  try{titleField.value=localStorage.getItem("revenue-heading")||defaultTitle}catch{}
  function updateHeading(){
    const value=titleField.value.trim();
    const changed=value&&value!==defaultTitle?value:"";
    try{
      if(changed)localStorage.setItem("revenue-heading",changed);
      else localStorage.removeItem("revenue-heading");
    }catch{temporary()}
    document.dispatchEvent(new CustomEvent("revenue-title",{detail:changed}));
  }
  titleField.oninput=updateHeading;
  titleField.onblur=()=>{if(!titleField.value.trim())titleField.value=defaultTitle};
  titleField.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)close()};
  find("#title-reset").onclick=()=>{titleField.value=defaultTitle;updateHeading()};
  controls.ontoggle=()=>{if(controls.open)controls.scrollIntoView({block:"nearest"})};
  async function applyPhoto(blob,save){
    const id=++revision,url=URL.createObjectURL(blob);
    try{
      const next=new Image();next.src=url;await next.decode();
      if(id!==revision)return;
      custom=next;refresh();
      if(save){
        status.textContent="正在保存…";
        try{await storage(true,blob);if(id===revision)status.textContent="已保存在此浏览器"}
        catch{temporary()}
      }
    }catch{if(id===revision)status.textContent="无法读取，请换一张图片"}
    finally{URL.revokeObjectURL(url)}
  }
  file.onchange=()=>{const blob=file.files[0];file.value="";if(blob)applyPhoto(blob,true)};
  slider.oninput=()=>{blurPx=Number(slider.value);refresh();try{localStorage.setItem("wall-blur",slider.value)}catch{temporary()}};
  find("#wall-reset").onclick=()=>{
    revision++;custom=null;blurPx=null;refresh();status.textContent="已恢复默认";
    try{localStorage.removeItem("wall-blur")}catch{temporary()}
    storage(true,null).catch(temporary);
  };
  try{const v=localStorage.getItem("wall-blur");if(v!==null&&+v>=0&&+v<=50)blurPx=+v}catch{}
  storage(false).then(blob=>{if(blob&&!revision)applyPhoto(blob,false)}).catch(temporary);
  addEventListener("resize",()=>{if(blurPx===null)refresh()});
  refresh();

  function paintBackground({ width: w, height: h, dpr }) {
    const ctx = background;
    const c = GLASS.colors;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const picture=custom||image;
    if (picture?.naturalWidth) {
      const blur=blurPx??autoBlur(),pad=0;
      const scale=Math.max((w+2*pad)/picture.naturalWidth,(h+2*pad)/picture.naturalHeight);
      const iw=picture.naturalWidth*scale;
      const ih=picture.naturalHeight*scale;
      const x=(w-iw)/2,y=(h-ih)/2;
      ctx.save();
      ctx.imageSmoothingQuality="high";
      if(blur && !("filter" in ctx)){
        const tiny=document.createElement("canvas");
        tiny.width=Math.ceil(w/blur);tiny.height=Math.ceil(h/blur);
        const t=tiny.getContext("2d");t.scale(tiny.width/w,tiny.height/h);
        t.drawImage(picture,x,y,iw,ih);ctx.drawImage(tiny,0,0,w,h);
      }else{
        ctx.filter="blur("+blur*dpr+"px) saturate("+100+"%)";
        if(blur){
          const edge=Math.ceil(blur*3);
          const layer=document.createElement("canvas");
          layer.width=Math.ceil(w+edge*2);layer.height=Math.ceil(h+edge*2);
          const g=layer.getContext("2d");
          for(const i of [-1,0,1])for(const j of [-1,0,1]){
            g.save();g.translate(edge+(i===1?2*w:0),edge+(j===1?2*h:0));
            g.scale(i?-1:1,j?-1:1);g.beginPath();g.rect(0,0,w,h);g.clip();
            g.drawImage(picture,x,y,iw,ih);g.restore();
          }
          ctx.drawImage(layer,-edge,-edge);
        }else ctx.drawImage(picture,x,y,iw,ih);
        ctx.filter="none";
      }
      const mist=ctx.createLinearGradient(0,0,0,h);
      mist.addColorStop(0,theme.matches?"#0819399e":"#fffdf549");
      mist.addColorStop(.48,theme.matches?"#0c204b80":"#fffafa18");
      mist.addColorStop(1,theme.matches?"#0b1846a3":"#e8faff32");
      ctx.fillStyle=mist;
      ctx.fillRect(0,0,w,h);
      ctx.restore();
      return;
    }
    // 用少量曲线叠出远近层次。亮色波带也让折射前后的位移容易辨认。
    const base = ctx.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, c.night); base.addColorStop(.42, c.ocean); base.addColorStop(1, c.violet);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const band = (draw, start, end) => {
      ctx.beginPath();
      draw(ctx);
      ctx.closePath();
      const gradient = ctx.createLinearGradient(w * .16, h * .67, w * .93, h * .22);
      gradient.addColorStop(0, start); gradient.addColorStop(1, end);
      ctx.save();ctx.shadowColor=theme.matches?"#010622a8":"#323fac5c";ctx.shadowBlur=Math.min(w,h)*.065*dpr;ctx.fillStyle = gradient;
      ctx.fill();ctx.restore();ctx.strokeStyle=theme.matches?"#cceeff50":"#ffffff96";ctx.lineWidth=1.4;ctx.stroke();
    };
    band(p => {
      p.moveTo(0, h * .78);
      p.bezierCurveTo(w * .31, h * .78, w * .32, h * .17, w * .69, h * .21);
      p.bezierCurveTo(w * .86, h * .24, w * .96, h * .11, w, h * .03);
      p.lineTo(w, h); p.lineTo(0, h);
    }, c.ocean, c.jade);
    band(p => {
      p.moveTo(0, h * .95);
      p.bezierCurveTo(w * .27, h * .90, w * .46, h * .75, w * .62, h * .55);
      p.bezierCurveTo(w * .79, h * .29, w * .87, h * .59, w, h * .38);
      p.lineTo(w, h); p.lineTo(0, h);
    }, c.violet, c.coral);
    band(p => {
      p.moveTo(0, h);
      p.bezierCurveTo(w * .35, h * .81, w * .49, h * .92, w * .69, h * .74);
      p.bezierCurveTo(w * .83, h * .59, w * .93, h * .77, w, h * .60);
      p.lineTo(w, h);
    }, c.night, c.peach);
        const glow=(x,y,r,color)=>{
      const g=ctx.createRadialGradient(w*x,h*y,0,w*x,h*y,r*Math.max(w,h));
      g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+"00");
      ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    };
    glow(.15,.09,.49,theme.matches?"#4262ce66":"#ffffffda");
    glow(.93,.29,.34,theme.matches?"#30deff50":"#e7ffffaa");
    glow(.62,.94,.48,theme.matches?"#a348eb5a":"#ffc9ffc0");
    glow(.06,.86,.42,theme.matches?"#007aff52":"#4893ff96");
    const shade = ctx.createLinearGradient(0, 0, w, h);
    shade.addColorStop(0, "#06142609"); shade.addColorStop(.65, "#081d2d0a"); shade.addColorStop(1, "#0c182d12");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  }

  function createWebGL() {
    const gl = lens.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) throw new Error("WebGL 不可用");
    const outline = `
      float sdRound(vec2 p, vec2 halfSize, float r) {
        vec2 q = abs(p) - halfSize + r;
        return length(max(q, 0.0)) + min(max(q.x,q.y),0.0) - r;
      }`;
    const vertex = `attribute vec2 a_pos; void main(){ gl_Position=vec4(a_pos,0.0,1.0); }`;
    const fragment = `
      precision highp float;
      uniform sampler2D u_scene;
      uniform vec2 u_view;
      uniform float u_dpr;
      uniform vec4 u_card;
      uniform vec2 u_pointer;
      uniform vec4 u_optics;
      uniform vec4 u_edge;
      uniform float u_follow;
      ${outline}
      vec3 sampleScene(vec2 p) { return texture2D(u_scene, p / u_view).rgb; }
      void main() {
        vec2 pixel = vec2(gl_FragCoord.x, u_view.y*u_dpr-gl_FragCoord.y)/u_dpr;
        vec2 halfSize=u_card.zw*.5;
        vec2 pos=pixel-u_card.xy-halfSize;
        float r=min(u_edge.x,min(halfSize.x,halfSize.y));
        float sd=sdRound(pos,halfSize,r);
        float alpha=1.0-smoothstep(-u_edge.y*.68,u_edge.y*.32,sd);
        if(alpha<.002) discard;
        // 用圆角距离场的法线模拟透镜边缘，边缘向内采样形成清楚的背景位移。
        vec2 n=vec2(sdRound(pos+vec2(1.,0.),halfSize,r)-sdRound(pos-vec2(1.,0.),halfSize,r),
                    sdRound(pos+vec2(0.,1.),halfSize,r)-sdRound(pos-vec2(0.,1.),halfSize,r))*.5;
        float depth=max(-sd,0.);
        float rim=1.0-smoothstep(0.,u_edge.z,depth);
        vec2 lightDelta=u_pointer-pixel;
        float nearby=1.0-smoothstep(14.,280.,length(lightDelta));
        vec2 lightDir=lightDelta/max(length(lightDelta),1.);
        vec2 shift=-n*u_optics.x*rim*rim + lightDir*nearby*u_follow*(.38+.62*rim);
        vec2 sampleAt=pixel+shift;
        float b=u_optics.y;
        vec3 soft=sampleScene(sampleAt)*.40
          + (sampleScene(sampleAt+vec2(b,0.))+sampleScene(sampleAt-vec2(b,0.))
          + sampleScene(sampleAt+vec2(0.,b))+sampleScene(sampleAt-vec2(0.,b)))*.15;
        // 窄边缘 RGB 分离，中心保持透明中性。
        vec2 prism=n*u_optics.w*rim;
        soft.r=mix(soft.r,sampleScene(sampleAt+prism).r,.48*rim);
        soft.b=mix(soft.b,sampleScene(sampleAt-prism).b,.48*rim);
        float edge=exp(-abs(depth-1.9)*.32);
        float topLight=max(0., dot(n,vec2(-.57,-.82)));
        float moving=max(0.,dot(n,lightDir))*nearby;
        float gloss=u_optics.z*(edge*(.12+.43*topLight+.54*moving)+.09*rim*nearby);
        vec3 color=mix(vec3(.085,.15,.22),soft,u_edge.w);
        color=mix(color,vec3(.99,1.,.98),min(gloss,.75));
        gl_FragColor=vec4(color,alpha);
      }`;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniforms = Object.fromEntries(["scene","view","dpr","card","pointer","optics","edge","follow"].map(name => [name, gl.getUniformLocation(program, "u_" + name)]));
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const direction of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, direction, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(uniforms.scene, 0);
    gl.uniform4f(uniforms.optics, GLASS.refraction, GLASS.blur, GLASS.highlight, GLASS.dispersion);
    gl.uniform4f(uniforms.edge, GLASS.radius, GLASS.feather, GLASS.rim, GLASS.transparency);
    gl.uniform1f(uniforms.follow, GLASS.follow);
    return (cards, changed) => {
      const { width, height, dpr } = size;
      gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, lens.width, lens.height);
      gl.clearColor(0,0,0,0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (changed) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
      gl.uniform2f(uniforms.view, width, height);
      gl.uniform1f(uniforms.dpr, dpr);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.enable(gl.SCISSOR_TEST);
      for (const { left, right, top, bottom, width: w, height: h } of cards) {
        const x = Math.max(0, Math.floor(left*dpr-4)), y = Math.max(0, Math.floor((height-bottom)*dpr-4));
        gl.scissor(x, y, Math.min(lens.width, Math.ceil(right*dpr+4))-x, Math.min(lens.height, Math.ceil((height-top)*dpr+4))-y);
        gl.uniform4f(uniforms.card, left, top, w, h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  // Safari 或设备禁用 WebGL 时，用 Canvas 切片重新采样，仍有真实位移。
  function createCanvasFallback() {
    const fresh = lens.cloneNode();
    lens.replaceWith(fresh);
    lens = fresh;
    const ctx = lens.getContext("2d");
    return cards => {
      const { width, height, dpr } = size;
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,width,height);
      for (const rect of cards) {
        const { left, top, right, bottom, width:w, height:h }=rect;
        const r=Math.min(GLASS.radius,w/2,h/2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(left+r,top);
        ctx.arcTo(right,top,right,bottom,r);
        ctx.arcTo(right,bottom,left,bottom,r);
        ctx.arcTo(left,bottom,left,top,r);
        ctx.arcTo(left,top,right,top,r);
        ctx.closePath(); ctx.clip();
        const stride = 12;
        for (let y=Math.max(0,top); y<Math.min(height,bottom); y+=stride) {
          for (let x=Math.max(0,left); x<Math.min(width,right); x+=stride) {
            const cx=x+stride/2, cy=y+stride/2;
            const localX=cx-left-w/2, localY=cy-top-h/2;
            const dx=pointer.x-cx, dy=pointer.y-cy, dist=Math.hypot(dx,dy);
            const pull=Math.max(0,1-dist/240)*GLASS.follow;
            const edgeX=Math.max(0,1-(w/2-Math.abs(localX))/GLASS.rim);
            const edgeY=Math.max(0,1-(h/2-Math.abs(localY))/GLASS.rim);
            const sx=Math.max(0,Math.min(width-stride,x-Math.sign(localX)*edgeX**2*GLASS.refraction+dx/Math.max(dist,1)*pull));
            const sy=Math.max(0,Math.min(height-stride,y-Math.sign(localY)*edgeY**2*GLASS.refraction+dy/Math.max(dist,1)*pull));
            ctx.drawImage(scene,sx*dpr,sy*dpr,stride*dpr,stride*dpr,x,y,stride+.6,stride+.6);
          }
        }
        ctx.fillStyle="rgba(17,33,50,"+(1-GLASS.transparency)+")";
        ctx.fillRect(left,top,w,h);
        const light=ctx.createLinearGradient(left,top,right,bottom);
        light.addColorStop(0,"rgba(236,255,255,"+GLASS.highlight*.57+")");
        light.addColorStop(.5,"#ffffff04"); light.addColorStop(1,"#ffd9c146");
        ctx.strokeStyle=light; ctx.lineWidth=GLASS.feather; ctx.stroke();
        const glow=ctx.createRadialGradient(pointer.x,pointer.y,0,pointer.x,pointer.y,145);
        glow.addColorStop(0,"rgba(234,251,255,"+GLASS.highlight*.16+")"); glow.addColorStop(1,"#ffffff00");
        ctx.fillStyle=glow; ctx.fillRect(left,top,w,h);
        ctx.restore();
      }
    };
  }

  let paint;
  try {
    paint = createWebGL();
    lens.dataset.renderer = "webgl";
    lens.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      paint = createCanvasFallback();
      lens.dataset.renderer = "canvas";
      size.dpr = 0;
      schedule();
    });
  } catch {
    paint = createCanvasFallback();
    lens.dataset.renderer = "canvas";
  }
  function render() {
    pending = false;
    const width = scene.clientWidth, height = scene.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.6);
    const changed = width !== size.width || height !== size.height || dpr !== size.dpr;
    if (changed) {
      size = { width, height, dpr };
      for (const canvas of [scene,lens]) {
        canvas.width = Math.round(width*dpr);
        canvas.height = Math.round(height*dpr);
      }
      paintBackground(size);
    }
    const cards = [...document.querySelectorAll(".tool-panel, .flow div")].map(node => node.getBoundingClientRect())
      .filter(rect => rect.width && rect.height && rect.bottom>0 && rect.top<height && rect.right>0 && rect.left<width);
    paint(cards, changed);
  }
  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(render);
    }
  }
  addEventListener("pointermove", event => {
    if (reducedMotion.matches) return;
    pointer.x=event.clientX; pointer.y=event.clientY;
    schedule();
  }, {passive:true});
  const resetLight = () => { pointer.x=pointer.y=-10000; schedule(); };
  document.addEventListener("pointerleave",resetLight);
  addEventListener("blur",resetLight);addEventListener("pointerup",e=>{if(e.pointerType!=="mouse")resetLight()});addEventListener("pointercancel",resetLight);
  reducedMotion.addEventListener("change",resetLight);
  addEventListener("resize",schedule,{passive:true});
  addEventListener("scroll",schedule,{passive:true});
  const observer = new ResizeObserver(schedule);
  observer.observe(document.querySelector("#root"));
  new MutationObserver(schedule).observe(document.querySelector("#root"),{childList:true,subtree:true});
  schedule();
})();

const motion=matchMedia("(prefers-reduced-motion: reduce)");
const surfaces=".file-card,.output-options label,.generate-button,.flow div,.tool-panel,.date-field input,.save-image-button,.review-actions button";
let previous;
function illuminate(e){
 const el=e.target.closest?.(surfaces);
 if(previous!==el)previous?.style.removeProperty("--shine");
 previous=el;
 if(!el||motion.matches)return;
 const r=el.getBoundingClientRect();
 el.style.setProperty("--shine","radial-gradient(155px circle at "+(e.clientX-r.left)+"px "+(e.clientY-r.top)+"px, var(--glint),transparent)");
}
addEventListener("pointermove",illuminate,{passive:true});
addEventListener("pointerdown",illuminate,{passive:true});
function clearLight(){previous?.style.removeProperty("--shine");previous=null}
document.addEventListener("pointerleave",clearLight);
addEventListener("pointerup",e=>{if(e.pointerType!=="mouse")clearLight()});
addEventListener("blur",clearLight);






