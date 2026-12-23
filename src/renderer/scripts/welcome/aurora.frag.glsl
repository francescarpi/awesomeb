precision highp float;
uniform vec2 res,mouse;
uniform float time,power,focus,lift,stars,pulse;
uniform vec3 tint;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.1+7.3)*.3+noise(p*4.3+3.1)*.15;}
float starfield(vec2 p,float s,float cut){vec2 g=p*s,i=floor(g),f=fract(g)-.5;float h=hash(i);vec2 o=(vec2(hash(i+3.),hash(i+9.))-.5)*.7;float tw=.6+.4*sin(time*(1.+h*2.)+h*60.);return step(cut,h)*smoothstep(.09,.0,length(f-o))*tw;}
void main(){
  vec2 uv=gl_FragCoord.xy/res;
  float asp=res.x/res.y;
  vec2 p=vec2((uv.x-.5)*asp,uv.y);
  vec2 m=vec2((mouse.x-.5)*asp,mouse.y);
  vec3 col=mix(vec3(.004,.012,.035),vec3(.012,.02,.075),uv.y);
  vec2 par=(mouse-.5)*.02;
  col+=(starfield(p+par,34.,.9)*vec3(.8,.9,1.)+starfield(p+par*2.+4.,17.,.93))*stars;
  vec3 au=vec3(0.);
  for(int i=0;i<5;i++){
    float k=float(i),z=k/4.;
    float x=p.x*mix(.85,1.9,z)+k*5.3;
    float near=exp(-pow(p.x-m.x,2.)*5.);
    float w=fbm(vec2(x*.75+time*.03,time*.055+k*2.7));
    float base=.16+z*.3+lift+(w-.5)*.62+(m.y-.5)*.1*near;
    float d=p.y-base;
    float r=fbm(vec2(x*7.+w*11.,time*.22+k));
    float fine=noise(vec2(x*34.+w*40.,time*.5));
    float ray=smoothstep(.22,.85,r)*(.72+.28*fine);
    float a=smoothstep(-.035,.045,d)*exp(-max(d,0.)*mix(6.2,2.3,r))*(.12+1.25*ray);
    a*=1.+.9*near;
    a*=mix(1.,exp(-p.x*p.x*9.)*1.7,focus);
    vec3 c=mix(tint,vec3(.06,.55,1.),smoothstep(.02,.3,d));
    c=mix(c,vec3(.5,.14,1.),smoothstep(.16,.58,d));
    au+=c*a*mix(.62,.34,z);
  }
  col+=au*power;
  vec2 q=vec2(p.x,p.y-.5);
  float l=length(q);
  col+=mix(tint,vec3(.1,.6,1.),.4)*exp(-l*4.5)*focus*.6;
  float ring=exp(-pow((l-pulse*1.1)*9.,2.))*exp(-pulse*2.2);
  float flash=exp(-l*2.4)*exp(-pulse*4.5)*1.5;
  col+=(mix(tint,vec3(1.),.45)*ring*.9+flash)*step(0.,pulse);
  col=1.-exp(-col*1.35);
  col+=(hash(gl_FragCoord.xy+fract(time))-.5)/160.;
  gl_FragColor=vec4(col,1.);
}
