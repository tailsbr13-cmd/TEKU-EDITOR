export const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
`
export const VERT = `#version 300 es
in vec2 p; out vec2 uv; uniform mat3 uM; uniform vec2 uSize;
void main(){ uv = p; vec2 q = (uM*vec3(p,1.)).xy; gl_Position = vec4(q/uSize*2.-1., 0., 1.); }`
/**
 * Quadro final em YUV 4:2:0 com a faixa de cor padrão de vídeo (BT.709, 16 a 235), a que toda TV, player e rede social espera.
 * Os planos Y, U e V saem em sequência, 4 bytes por ponto: uW é a largura da textura e uS, a linha de Y (ambas em pontos).
 */
export const YUV = `#version 300 es
precision highp float; precision highp int; uniform sampler2D t; uniform ivec2 uD; uniform int uW, uS; out vec4 o;
vec3 at(int x,int y){ return texelFetch(t, ivec2(min(x,uD.x-1), min(y,uD.y-1)), 0).rgb; }
const vec3 K=vec3(.2126,.7152,.0722);
void main(){ int n=int(gl_FragCoord.y)*uW+int(gl_FragCoord.x), Y=uS*uD.y, C=uS/2, P=C*(uD.y/2); vec4 r;
 if(n<Y){ int y=n/uS, x=(n-y*uS)*4; for(int i=0;i<4;i++) r[i]=(16.+219.*dot(at(x+i,y),K))/255.; o=r; return; }
 n-=Y; bool v=n>=P; if(v) n-=P; int j=n/C, b=(n-j*C)*4, y=j*2;
 for(int i=0;i<4;i++){ int x=(b+i)*2; vec3 c=(at(x,y)+at(x+1,y)+at(x,y+1)+at(x+1,y+1))*.25; float l=dot(c,K); r[i]=(128.+224.*(v?(c.r-l)/1.5748:(c.b-l)/1.8556))/255.; } o=r; }`
export const COPY = HEAD + `uniform sampler2D t; uniform float uFlip; void main(){ o = texture(t, vec2(uv.x, mix(uv.y, 1.-uv.y, uFlip))); }`

/** Recorte, mosaico, chroma key, correção de cor e filtro. */
const grade = (mat: boolean) => HEAD + `
uniform sampler2D t; uniform vec4 uCrop; uniform vec2 uTexel, uOut; uniform float uMosaic, uSharp;
uniform vec4 uA; /* brilho contraste saturação temperatura */ uniform vec4 uB; /* matiz luzes sombras vinheta */
uniform bool uKey; uniform vec3 uKeyC; uniform vec3 uKeyP;
uniform float uExp; uniform bool uCurOn; uniform sampler2D uCur; uniform mediump sampler3D uLut; uniform float uLutK, uLutN;
uniform int uMk; uniform vec4 uMb; uniform vec4 uMp; /* rotação borda cantos inverter */ uniform float uMa;
uniform float uF; uniform vec3 uLift, uGam, uGain; uniform vec3 uFx; /* sat con fade */
float mask(){
  vec2 q = (uv-.5-uMb.xy)*vec2(uMa,1.); float s=sin(-uMp.x), k=cos(-uMp.x); q = mat2(k,s,-s,k)*q;
  vec2 h = uMb.zw*vec2(uMa,1.)*.5; float f = max(uMp.y*.5, .002), d;
  if(uMk==1){ float r = uMp.z*min(h.x,h.y); vec2 e = abs(q)-h+r; d = length(max(e,0.))+min(max(e.x,e.y),0.)-r; }
  else if(uMk==2){ float l = length(q/h); d = (l-1.)*min(h.x,h.y); }
  else if(uMk==3) d = q.y; else d = abs(q.y)-h.y;
  float m = 1.-smoothstep(-f, f, d); return uMp.w>.5 ? 1.-m : m; }
${mat ? `uniform sampler2D uMat, uBgT; uniform vec2 uMatTx; uniform vec3 uMatP; uniform int uBgM; uniform vec3 uBgC;
/** Máscara do recorte. Na borda, olha a cor do vídeo em resolução cheia para decidir a que lado cada ponto pertence. */
float cut(vec2 u){
  float m = texture(uMat,u).r, a = texture(uMat,u+uMatTx*1.5).r, b = texture(uMat,u-uMatTx*1.5).r, d = texture(uMat,u+uMatTx*vec2(1.5,-1.5)).r, e = texture(uMat,u+uMatTx*vec2(-1.5,1.5)).r;
  float lo = min(m,min(min(a,b),min(d,e))), hi = max(m,max(max(a,b),max(d,e)));
  if(hi-lo>.06){
    vec3 c = texture(t,u).rgb; vec2 g = (floor(u/uMatTx)+.5)*uMatTx; float S=0., W=1e-4;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 q = g+vec2(x,y)*uMatTx, r = (q-u)/uMatTx; vec3 z = texture(t,q).rgb-c; float w = exp(-dot(z,z)*70.-dot(r,r)*.45); S += w*texture(uMat,q).r; W += w; }
    m = mix(m, S/W, min(1.,W*4.)*.85);
  }
  float w = mix(.06,.5,uMatP.y), k = .5+uMatP.x*.4; m = clamp((m-(k-w))/(2.*w),0.,1.); return uMatP.z>.5 ? 1.-m : m; }` : ''}
vec2 cc(vec3 c){ return vec2(-.168736*c.r-.331264*c.g+.5*c.b, .5*c.r-.418688*c.g-.081312*c.b); }
void main(){
  vec2 u = uv;
  if(uMosaic>0.){ vec2 n = uOut/max(2., uMosaic*.14*max(uOut.x,uOut.y)); u = (floor(u*n)+.5)/n; }
  u = clamp(mix(uCrop.xy, 1.-uCrop.zw, u), uCrop.xy, 1.-uCrop.zw);
  vec4 s = texture(t,u);
  if(uSharp>0.){ vec4 b = (texture(t,u+vec2(uTexel.x,0))+texture(t,u-vec2(uTexel.x,0))+texture(t,u+vec2(0,uTexel.y))+texture(t,u-vec2(0,uTexel.y)))*.25; s.rgb = clamp(s.rgb+(s.rgb-b.rgb)*uSharp*2.5, 0., s.a); }
  float a = s.a; vec3 c = a>0. ? s.rgb/a : vec3(0);
  if(uKey){
    vec2 k = cc(uKeyC), v = cc(c); float lo = uKeyP.x*.5; float m = smoothstep(lo, lo+uKeyP.y*.5+.002, distance(v,k));
    vec2 d = normalize(k+1e-5); float pr = max(dot(v,d),0.)*uKeyP.z; vec2 n = v-d*pr;
    float y = dot(c, vec3(.299,.587,.114)); c = clamp(vec3(y+1.402*n.y, y-.344136*n.x-.714136*n.y, y+1.772*n.x),0.,1.); a *= m;
  }
  if(uExp!=0.) c = pow(pow(c,vec3(2.2))*exp2(uExp*2.), vec3(1./2.2));
  c *= exp2(uA.x*1.5);
  c = (c-.5)*(1.+uA.y*(uA.y>0.?1.:.8))+.5;
  c *= vec3(1.+uA.w*.25, 1., 1.-uA.w*.25); c *= vec3(1.+uB.x*.12, 1.-uB.x*.12, 1.+uB.x*.12);
  float l = clamp(luma(c),0.,1.); c += uB.y*.45*smoothstep(.45,1.,l)*(uB.y>0.?(1.-l*.4):1.); c += uB.z*.35*(1.-smoothstep(0.,.55,l))*(uB.z>0.?smoothstep(0.,.08,l)+.2:1.);
  c = mix(vec3(luma(c)), c, 1.+uA.z);
  c = clamp(c,0.,1.);
  if(uCurOn){ vec3 z = c*(255./256.)+.5/256.; c = vec3(texture(uCur,vec2(z.r,.5)).r, texture(uCur,vec2(z.g,.5)).g, texture(uCur,vec2(z.b,.5)).b); }
  if(uLutK>0.) c = mix(c, clamp(texture(uLut, c*(uLutN-1.)/uLutN+.5/uLutN).rgb,0.,1.), uLutK);
  if(uF>0.){
    vec3 f = pow(clamp(c*uGain+uLift*(1.-c),0.,1.), 1./uGam); f = mix(vec3(luma(f)), f, uFx.x); f = (f-.5)*uFx.y+.5; f = f*(1.-uFx.z)+uFx.z*.9*vec3(1.,.98,.95);
    c = mix(c, clamp(f,0.,1.), uF);
  }
  if(uB.w!=0.){ float d = distance(uv,vec2(.5))*1.414; c *= 1.-uB.w*smoothstep(.35,1.05,d); }
  ${mat ? `{
    float m = cut(mix(uCrop.xy, 1.-uCrop.zw, uv));
    if(uBgM==0) a *= m;
    else { vec4 z = texture(uBgT, mix(uCrop.xy, 1.-uCrop.zw, uv)); vec3 g = uBgM==1 ? z.rgb/max(z.a,.004) : uBgM==2 ? uBgC : vec3(luma(c)); c = mix(clamp(g,0.,1.), c, m); }
  }` : ''}
  if(uMk>0) a *= mask();
  o = vec4(clamp(c,0.,1.)*a, a);
}`
/** Duas versões: o cálculo do recorte só existe na que é usada por clipes recortados, para não pesar nos demais. */
export const GRADE = grade(false), GRADE_MAT = grade(true)
/** Só o fundo, com a pessoa retirada, para ser desfocado em separado. */
export const MCUT = HEAD + `uniform sampler2D t, uMat; uniform float uInv; void main(){ float m = texture(uMat,uv).r; m = uInv>.5 ? 1.-m : m; m = 1.-smoothstep(.02,.5,m); o = vec4(texture(t,uv).rgb*m, max(m,.004)); }`
// sem lista de pesos: índice variável em shader derruba algumas placas (e o emulador do Android), além de ser mais lento
export const BLUR = HEAD + `uniform sampler2D t; uniform vec2 uD; vec4 two(float k){ return texture(t,uv+uD*k)+texture(t,uv-uD*k); }
void main(){ o = (texture(t,uv)*.1964 + two(1.)*.1748 + two(2.)*.1213 + two(3.)*.0655 + two(4.)*.0275 + two(5.)*.009 + two(6.)*.0024)/.9974; }`

/** Composição de uma camada com opacidade e modos de mesclagem. */
export const COMP = HEAD + `uniform sampler2D t, uBack; uniform float uOp; uniform vec2 uFlipUv, uSizeF; uniform int uBlend; uniform float uAA;
vec3 bl(vec3 b, vec3 s){
  if(uBlend==1) return b*s; if(uBlend==2) return 1.-(1.-b)*(1.-s);
  if(uBlend==3) return mix(2.*b*s, 1.-2.*(1.-b)*(1.-s), step(.5,b)); if(uBlend==4) return min(b+s,1.);
  if(uBlend==5) return min(b,s); if(uBlend==6) return max(b,s); if(uBlend==7) return abs(b-s);
  if(uBlend==8) return mix(2.*b*s+b*b*(1.-2.*s), sqrt(b)*(2.*s-1.)+2.*b*(1.-s), step(.5,s)); return s; }
void main(){ vec4 s = texture(t, mix(uv, 1.-uv, uFlipUv))*uOp;
  if(uAA>0.){ vec2 e = min(uv,1.-uv)/max(fwidth(uv),1e-6); s *= clamp(min(e.x,e.y)+.5,0.,1.); }
  if(uBlend==0){ o = s; return; }
  vec3 b = texture(uBack, gl_FragCoord.xy/uSizeF).rgb; vec3 c = s.a>0. ? s.rgb/s.a : vec3(0); o = vec4(mix(b, bl(b,c), s.a), 1.); }`

const TR = ['fade', 'black', 'white', 'slideL', 'slideR', 'slideU', 'slideD', 'wipe', 'clock', 'circle', 'zoom', 'spin', 'blur', 'pixel', 'glitch', 'blinds', 'flash', 'whip', 'shake', 'diag', 'doors', 'diamond', 'heart', 'ripple', 'leak', 'burn']
export const transIndex = (id: string) => Math.max(0, TR.indexOf(id))
export const TRANS = HEAD + `uniform sampler2D a, b; uniform float k; uniform int ty; uniform float ar;
vec4 A(vec2 u){ return texture(a,clamp(u,0.,1.)); } vec4 B(vec2 u){ return texture(b,clamp(u,0.,1.)); }
vec4 push(vec2 d){ vec2 u=uv+d*k; return (u.x>=0.&&u.x<=1.&&u.y>=0.&&u.y<=1.)?A(u):B(u-d); }
float heart(vec2 p){ p.y = -p.y+.28; p.x = abs(p.x); if(p.y+p.x>1.) return sqrt(dot(p-vec2(.25,.75),p-vec2(.25,.75)))-.353553; vec2 q=p-vec2(0,1), r=p-.5*max(p.x+p.y,0.); return sqrt(min(dot(q,q),dot(r,r)))*sign(p.x-p.y); }
float nz(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rnd(i),rnd(i+vec2(1,0)),f.x),mix(rnd(i+vec2(0,1)),rnd(i+vec2(1,1)),f.x),f.y); }
void main(){ float e = k*k*(3.-2.*k); vec2 c = uv-.5;
 if(ty==1||ty==2){ vec4 m=vec4(vec3(ty==1?0.:1.),1.); o = k<.5?mix(A(uv),m,k*2.):mix(m,B(uv),k*2.-1.); }
 else if(ty==3) o=push(vec2(1,0)); else if(ty==4) o=push(vec2(-1,0)); else if(ty==5) o=push(vec2(0,1)); else if(ty==6) o=push(vec2(0,-1));
 else if(ty==7) o=mix(A(uv),B(uv),smoothstep(-.03,.03,k*1.06-.03-uv.x));
 else if(ty==8){ float g=atan(c.x,-c.y)/6.28318; g=g<0.?g+1.:g; o=mix(A(uv),B(uv),k>=1.?1.:step(g,k)); }
 else if(ty==9){ float d=length(c*vec2(ar,1.)), r=e*length(vec2(ar,1.))*.52; o=mix(B(uv),A(uv),smoothstep(r-.01,r+.01,d)); }
 else if(ty==10){ o=mix(A(.5+c/(1.+e*2.)),B(.5+c*(1.6-.6*e)),smoothstep(.25,.75,k)); }
 else if(ty==11){ float g=e*3.14159; vec2 q=c*vec2(ar,1.); mat2 m=k<.5?mat2(cos(g),-sin(g),sin(g),cos(g)):mat2(cos(g-3.14159),-sin(g-3.14159),sin(g-3.14159),cos(g-3.14159)); q=m*q/vec2(ar,1.)*(1.-.35*sin(k*3.14159)); o=mix(A(.5+q),B(.5+q),smoothstep(.4,.6,k)); }
 else if(ty==12){ float r=.045*sin(k*3.14159); vec4 s=vec4(0); for(int i=0;i<24;i++){ float f=float(i)*2.39996; vec2 d=vec2(cos(f),sin(f)*ar)*sqrt(float(i)/24.)*r; s+=mix(A(uv+d),B(uv+d),e);} o=s/24.; }
 else if(ty==13){ float n=mix(300.,14.,sin(k*3.14159)); vec2 g=vec2(n*ar,n); vec2 u=(floor(uv*g)+.5)/g; o=k<.5?A(u):B(u); }
 else if(ty==14){ float s=sin(k*3.14159); float r=rnd(vec2(floor(uv.y*18.),floor(k*14.))); vec2 d=vec2((r-.5)*.25*s*step(.45,r),0); vec2 q=vec2(.018*s,0); vec4 x=k<.5?A(uv+d):B(uv+d); float r1=(k<.5?A(uv+d+q):B(uv+d+q)).r, b1=(k<.5?A(uv+d-q):B(uv+d-q)).b; o=vec4(r1,x.g,b1,1.); }
 else if(ty==16){ float s=1.-abs(k*2.-1.); o=k<.5?A(uv):B(uv); o.rgb=min(vec3(1.),o.rgb*(1.+3.*s*s)+s*s*s); }
 else if(ty==17){ float s=sin(k*3.14159); vec4 q=vec4(0); for(int i=0;i<14;i++){ vec2 u=uv+vec2(e*3.+(float(i)/14.-.5)*.45*s,0.); vec2 f=vec2(1.-abs(mod(u.x,2.)-1.),u.y); q+=e<.5?A(f):B(vec2(1.-f.x,f.y)); } o=q/14.; }
 else if(ty==18){ float s=sin(k*3.14159), n=floor(k*22.); vec2 d=(vec2(rnd(vec2(n,1.)),rnd(vec2(n,2.)))-.5)*.16*s; vec2 u=.5+c*(1.-.16*s)+d; o=k<.5?A(u):B(u); }
 else if(ty==19){ float g=(uv.x+uv.y)*.5; o=mix(A(uv),B(uv),smoothstep(-.02,.02,k*1.04-.02-g)); }
 else if(ty==20){ float x=abs(c.x), h=e*.5; vec2 u=vec2(uv.x+(c.x<0.?h:-h),uv.y); o=x<h?B(uv):A(u); if(x>=h) o.rgb*=1.-.35*e; }
 else if(ty==21){ float d=abs(c.x)*ar+abs(c.y), r=e*(ar+1.)*.52; o=mix(B(uv),A(uv),smoothstep(r-.008,r+.008,d)); }
 else if(ty==22){ float z=max(.0001,e*e*6.); float d=heart(c*vec2(ar,1.)/z*1.15)*z; o=k<=0.?A(uv):mix(B(uv),A(uv),smoothstep(-.006,.006,d)); if(k>=1.) o=B(uv); }
 else if(ty==23){ float s=sin(k*3.14159); vec2 q=c*vec2(ar,1.); float l=length(q); vec2 d=normalize(q+1e-5)*sin(l*26.-k*22.)*.035*s/vec2(ar,1.); o=mix(A(uv+d),B(uv+d),e); }
 else if(ty==24){ float s=sin(k*3.14159); vec2 p=vec2(mix(-.2,1.2,k),.35); float g=exp(-2.2*length((uv-p)*vec2(ar*.7,1.))), h=exp(-3.*length((uv-vec2(1.-p.x,.8))*vec2(ar*.7,1.))); o=mix(A(uv),B(uv),smoothstep(.35,.65,k)); o.rgb=1.-(1.-o.rgb)*(1.-min(vec3(1.),(vec3(1.,.55,.18)*g*1.7+vec3(1.,.2,.4)*h*1.3)*s)); }
 else if(ty==25){ float n=nz(uv*vec2(ar,1.)*5.)*.65+nz(uv*vec2(ar,1.)*17.)*.35, q=k*1.24-.12, d=n-q; o=d>0.?A(uv):B(uv); float g=smoothstep(.09,0.,d)*step(0.,d); o.rgb=mix(o.rgb,vec3(1.,.45,.08)*(1.-smoothstep(.0,.05,d))+vec3(.06,.02,.0),g*(1.-step(1.,k))*step(.0001,k)); }
 else if(ty==15) o=mix(A(uv),B(uv),step(fract(uv.x*10.),k));
 else o=mix(A(uv),B(uv),k); }`

const FX = ['mosaic', 'blur', 'zoomblur', 'glitch', 'rgb', 'shake', 'pulse', 'vhs', 'grain', 'wave', 'mirror', 'flash', 'leak', 'vignette', 'edges', 'poster', 'negative']
export const fxIndex = (id: string) => FX.indexOf(id)
/** Efeitos aplicados sobre tudo o que está abaixo, com região opcional. */
export const EFFECT = HEAD + `uniform sampler2D t, bl; uniform int ty; uniform float k, T, ar; uniform vec2 px;
uniform bool uReg; uniform vec4 uBox; uniform float uRot, uFeather, uOp; uniform bool uRound;
vec3 S(vec2 u){ return texture(t,clamp(u,0.,1.)).rgb; }
void main(){ vec3 b=texture(t,uv).rgb, c=b; vec2 q=uv-.5; float ph=floor(T*12.);
 if(ty==0){ float n=mix(90.,7.,sqrt(k)); vec2 g=vec2(n*ar,n); c=S((floor(uv*g)+.5)/g); }
 else if(ty==1) c=texture(bl,uv).rgb;
 else if(ty==2){ c=vec3(0); for(int i=0;i<20;i++) c+=S(.5+q*(1.-k*.32*float(i)/20.)); c/=20.; }
 else if(ty==3){ float r=rnd(vec2(floor(uv.y*22.),ph)), g=step(1.-k*.5,rnd(vec2(ph,3.))+.25*k); vec2 d=vec2((r-.5)*.3*k*step(.6,r)*g,0); float s=.014*k*(g+.25); c=vec3(S(uv+d+vec2(s,0)).r,S(uv+d).g,S(uv+d-vec2(s,0)).b); }
 else if(ty==4){ vec2 d=vec2(cos(T*2.),sin(T*2.))*.022*k; c=vec3(S(uv+d).r,b.g,S(uv-d).b); }
 else if(ty==5){ vec2 d=(vec2(sin(T*31.)+sin(T*47.),cos(T*37.)+sin(T*53.)))*.012*k; c=S(.5+q*(1.-.05*k)+d); }
 else if(ty==6){ float w=pow(1.-fract(T*2.),3.); c=S(.5+q*(1.-.22*k*w)); }
 else if(ty==7){ float w=sin(uv.y*9.+T*3.)*.002+(rnd(vec2(floor(uv.y*240.),ph))-.5)*.006; vec2 d=vec2(w*k*1.6,0); c=vec3(S(uv+d+vec2(.006*k,0)).r,S(uv+d).g,S(uv+d-vec2(.006*k,0)).b); c=mix(c,vec3(luma(c)),.25*k); c*=1.-.16*k*(.5+.5*sin(uv.y*700.)); c+=(rnd(uv+fract(T))-.5)*.12*k; float bar=smoothstep(.03,0.,abs(fract(uv.y+T*.12)-.5)); c+=bar*.12*k; }
 else if(ty==8){ float n=rnd(floor(uv/px/1.5)*px+fract(ph*.137))-.5; c=b+n*.42*k*(1.-.5*luma(b)); }
 else if(ty==9) c=S(uv+vec2(sin(uv.y*16.+T*4.),cos(uv.x*14.+T*3.6))*.022*k);
 else if(ty==10){ vec2 u=uv; u.x=u.x>.5?1.-u.x:u.x; if(k>.75) u.y=u.y>.5?1.-u.y:u.y; c=S(u); }
 else if(ty==11){ float w=pow(1.-fract(T*3.),4.); c=mix(b,vec3(1),w*k); }
 else if(ty==12){ vec2 p=vec2(.5+.55*sin(T*.7),.15+.3*cos(T*.5)); float g=exp(-3.2*length((uv-p)*vec2(ar,1.)*.8)); float h=exp(-4.*length((uv-vec2(1.-p.x,.95))*vec2(ar,1.))); c=1.-(1.-b)*(1.-(vec3(1.,.42,.12)*g+vec3(1.,.15,.35)*h)*k*1.2); }
 else if(ty==13) c=b*(1.-k*smoothstep(.25,.85,length(q*vec2(mix(1.,ar,.35),1.))*1.1));
 else if(ty==14){ vec2 d=px*1.5; float gx=luma(S(uv+vec2(d.x,0)))-luma(S(uv-vec2(d.x,0))), gy=luma(S(uv+vec2(0,d.y)))-luma(S(uv-vec2(0,d.y))); float g=clamp(length(vec2(gx,gy))*5.,0.,1.); c=mix(b,mix(b*.1,vec3(1.,.93,.8),g),k); }
 else if(ty==15){ float n=mix(16.,3.,k); c=floor(b*n+.5)/n; }
 else if(ty==16) c=mix(b,1.-b,k);
 float m=1.;
 if(uReg){ vec2 d=(uv-uBox.xy)*vec2(ar,1.); float s=sin(-uRot),cs=cos(-uRot); d=mat2(cs,s,-s,cs)*d; vec2 h=uBox.zw*vec2(ar,1.)*.5; float f=max(uFeather*min(h.x,h.y)*2.,.0015);
   if(uRound) m=1.-smoothstep(1.-f/min(h.x,h.y),1.,length(d/h)); else { vec2 e=h-abs(d); m=clamp(min(e.x,e.y)/f,0.,1.); } }
 o=vec4(mix(b,clamp(c,0.,1.),m*uOp),1.); }`

/**
 * Separa um programa em que cada `ty` é um ramo e devolve só o ramo pedido. O programa inteiro não cabe no compilador
 * de alguns Androids ("memory exhausted"); em pedaços cabe em todos, e a imagem é a mesma.
 */
export function branch(src: string, type: number): string {
  const at = src.search(/ (?:else )?if\(ty==/), pre = src.slice(0, at), parts = src.slice(at).split(/\s(?:else )?if\((?=ty==)/).slice(1)
  const last = parts.length - 1; let tail = '', rest = ''
  // depois do último ramo vem o caso geral (transições) ou o recorte da região (efeitos)
  const own = parts.map((p, i) => { const c = p.indexOf(')'), ids = [...p.slice(0, c).matchAll(/ty==(\d+)/g)].map(m => +m[1]); let body = p.slice(c + 1); if (i === last) { const e = body.search(/\n (?:else |float m=1\.)/); tail = body.slice(e); body = body.slice(0, e) } return { ids, body } })
  if (tail.startsWith('\n else ')) { const e = tail.lastIndexOf('}'); rest = tail.slice(7, e); tail = tail.slice(e) }
  return pre.replace('uniform int ty;', `const int ty=${type};`) + ' ' + (own.find(o => o.ids.includes(type))?.body ?? rest) + tail
}
