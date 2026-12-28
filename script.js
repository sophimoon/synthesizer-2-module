'use strict';
// Transcribed directly from the instrumental introduction of the supplied
// slowed MP3. Four bars, grid-quantized at 110 BPM. No full-song audio is played.
const progression = [
  { root: "C#1", chord: ["F#3", "A3", "C#4", "E4"] },
  { root: "E1", chord: ["E3", "G#3", "B3", "F#4"] },
  { root: "A0", chord: ["A3", "C#4", "E4", "B4"] },
  { root: "G#0", chord: ["G#3", "C4", "D#4", "F#4"] },
];

// Lead onsets, pitches, gate lengths and relative accents read from the
// uploaded introduction. Bars 5–8 are the next pass of that same motif.
const melodyBars = [
  [[0,"A4",1.55,.92],[3,"A4",1.55,.94],[6,"A4",1.32,.83],[10,"G#4",1.35,.87],[13,"G#4",1.44,.94]],
  [[0,"D5",1.55,.96],[3,"D5",1.45,.95],[6,"C#5",1.30,.85],[10,"C#5",1.38,.87]],
  [[0,"A4",1.52,.90],[3,"A4",1.50,.95],[6,"A4",1.33,.91],[10,"G#4",1.40,.94],[13,"G#4",1.42,.91]],
  [[0,"D5",1.50,.92],[3,"D5",1.50,.98],[6,"C#5",1.35,.91],[10,"C#5",1.30,.88],[14,"C#5",1.38,.90]],
  [[0,"A4",1.45,.94],[3,"A4",1.40,.91],[6,"A4",1.30,.90],[10,"G#4",1.35,.87],[13,"G#4",1.35,.94]],
  [[0,"D5",1.45,.95],[3,"D5",1.40,.91],[6,"C#5",1.30,.90],[10,"C#5",1.30,.93]],
  [[0,"A4",1.45,.90],[3,"A4",1.40,.92],[6,"A4",1.30,.87],[10,"G#4",1.35,.91],[13,"G#4",1.35,.95]],
  [[0,"D5",1.45,.94],[3,"D5",1.40,.92],[6,"C#5",1.30,.91],[10,"C#5",1.30,.90],[14,"C#5",1.30,.92]],
];

const STEPS = 16, BARS = 4;
const tracks = {kick:'Kick',clap:'Clap',hat:'Closed Hat',openHat:'Open Hat',bass:'Bass',chords:'Chords',melody:'Melody'};
const tonal = ['bass','chords','melody'];
const groups = ['drums',...tonal];
const patternNames = ['A · Base','B · Hook','C · Flip','D · Glitch'];
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const clamp = (v,a=0,b=1) => Math.max(a,Math.min(b,v));
const chance = p => Math.random() < p, choose = a => a[Math.floor(Math.random()*a.length)];
function hz(note) {
  const [, pitch, octave] = /^([A-G]#?)(-?\d+)$/.exec(note);
  const semitone = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'].indexOf(pitch);
  return 440*2**(((Number(octave)+1)*12+semitone-69+.17)/12);
}
const harmony = progression.map(({root,chord}) => ({root:hz(root),chord:chord.map(hz)}));
const emptyBar = () => Object.fromEntries(Object.keys(tracks).map(t=>[t,Array(STEPS).fill(null)]));
const emptyBank = () => Array.from({length:BARS},emptyBar);
function newCell(t,b,i) {
  const base={on:true,reg:0,velocity:i%4===0?.9:.72,length:1};
  if(t==='kick') return {...base,velocity:i%4===0?.92:.62};
  if(t==='clap') return {...base,velocity:.78};
  if(t==='hat') return {...base,velocity:i%4===2?.58:.29};
  if(t==='openHat') return {...base,velocity:.5};
  if(t==='bass') return {...base,length:i%4===0?1.75:.85};
  if(t==='chords') return {...base,length:1.5,velocity:.65};
  const source=melodyBars[b].find(n=>n[0]===i);
  return {...base,hz:source?hz(source[1]):harmony[b].chord[(i+Math.floor(i/4))%4]*2,length:source?source[2]:1,velocity:source?source[3]:.7};
}
function preset(p) {
  const bank=emptyBank();
  bank.forEach((r,b)=>{
    const add=(t,i,o={})=>{r[t][i]={...newCell(t,b,i),...o}};
    const kick=p===3?[0,4,7,10,12,15]:p===2?[0,3,4,8,11,12]:[0,4,8,12];
    kick.forEach(i=>add('kick',i)); [4,12].forEach(i=>add('clap',i));
    if(p>=2||b===3) add('clap',15,{velocity:.4});
    (p===3?[0,2,3,5,6,8,9,10,11,13,14,15]:[0,2,4,6,8,10,12,14]).forEach(i=>add('hat',i));
    [6,14].forEach(i=>add('openHat',i));
    (p===2?[0,2,5,7,8,10,13,15]:[0,3,6,8,11,14]).forEach(i=>add('bass',i,{reg:p>=2&&i%4===3?1:0}));
    (p===3?[0,3,6,8,11,14]:[2,6,10,14]).forEach(i=>add('chords',i,{reg:p===2&&i===14?1:0}));
    if(p===0) add('chords',0,{length:7,velocity:.3,pad:true});
    const src=melodyBars[p===1?b+4:b];
    src.forEach(([i,n,len,v],j)=>{
      const step=p===2&&j%3===2?Math.min(15,i+1):i;
      add('melody',step,{hz:hz(n),length:p===3?Math.min(1,len):len,velocity:v,reg:p===2&&j%3===1?-1:p===3&&j%2===0?1:0});
    });
    if(p===3) [5,13].forEach(i=>add('melody',i,{reg:-1,length:.5}));
  });
  return bank;
}
const state={
  master:+$('#masterVolume').value,bpm:+$('#bpm').value,macro:0,x:1,y:0,
  selectedPattern:0,selectedBar:0,follow:true,banks:patternNames.map((_,i)=>preset(i)),
  registers:Object.fromEntries(tonal.map(t=>[t,0])),
  mute:Object.fromEntries(Object.keys(tracks).map(t=>[t,false])),solo:Object.fromEntries(Object.keys(tracks).map(t=>[t,false])),
  instruments:Object.fromEntries($$('.instrument-card').map(card=>[card.dataset.instrument,{
    ...Object.fromEntries([...card.querySelectorAll('[data-param]')].map(i=>[i.dataset.param,+i.value])),on:true,fx:[false,false]
  }]))
};

/* Native Web Audio — voices only come from enabled sequencer cells. */
class SynthEngine {
  constructor() { this.running=false; this.request=0; this.sources=new Map(); this.visual=[]; this.channels={}; this.routes={}; this.lookAhead=.075; }
  init() {
    const C=window.AudioContext||window.webkitAudioContext;
    if(!C) throw new Error('Web Audio not supported');
    const c=this.c=new C({latencyHint:'interactive'});
    this.mix=c.createGain();
    this.master=c.createGain(); this.master.gain.value=0;
    this.masterDrive=this.shaper(this.mix,this.curve(5));
    this.masterCrush=this.shaper(this.masterDrive.output,this.crushCurve(12));
    this.filter=c.createBiquadFilter(); this.filter.type='lowpass'; this.filter.Q.value=.7;
    this.limiter=c.createDynamicsCompressor();
    Object.assign(this.limiter.threshold,{value:-8}); this.limiter.knee.value=10; this.limiter.ratio.value=10; this.limiter.attack.value=.003; this.limiter.release.value=.15;
    this.analyser=c.createAnalyser(); this.analyser.fftSize=1024; this.analyser.smoothingTimeConstant=.6;
    this.wave=new Float32Array(this.analyser.fftSize);
    this.masterCrush.output.connect(this.filter).connect(this.master).connect(this.limiter).connect(this.analyser).connect(c.destination);
    // Spectral profile measured from isolated lead attacks in the uploaded intro:
    // prominent odd harmonics, with weak even harmonics.
    const leadHarmonics=new Float32Array([0,1,.08,.51,.035,.31,.035,.23,.025,.14,.03,.075,.03,.05]);
    this.leadWave=c.createPeriodicWave(new Float32Array(leadHarmonics.length),leadHarmonics);
    this.noise=c.createBuffer(1,c.sampleRate,c.sampleRate);
    const noise=this.noise.getChannelData(0); for(let i=0;i<noise.length;i++) noise[i]=Math.random()*2-1;
    for(const [name,level] of Object.entries({drums:.52,bass:.40,chords:.30,melody:.39})) {
      const input=c.createGain(), output=c.createGain(), pump=c.createGain();
      input.connect(pump); let tail=pump; const ch={input,output,pump,level};
      if(name==='drums') {
        ch.drive=this.shaper(tail,this.curve(3)); tail=ch.drive.output;
        ch.crush=this.shaper(tail,this.crushCurve(16)); tail=ch.crush.output;
        const conv=c.createConvolver(), buffer=c.createBuffer(2,Math.floor(c.sampleRate*.45),c.sampleRate);
        for(let q=0;q<2;q++){const a=buffer.getChannelData(q);for(let i=0;i<a.length;i++) a[i]=(Math.random()*2-1)*(1-i/a.length)**3}
        conv.buffer=buffer; ch.reverb=this.effect(tail,conv); tail=ch.reverb.output;
      } else if(name==='bass') {
        ch.crunch=this.shaper(tail,this.curve(3));tail=ch.crunch.output;
        const filters=Array.from({length:4},(_,i)=>{const f=c.createBiquadFilter();f.type='allpass';f.frequency.value=260+i*220;f.Q.value=.8;this.lfo(f.frequency,150+i*25,.42);return f});
        filters.slice(1).forEach((f,i)=>filters[i].connect(f)); ch.phaser=this.effect(tail,filters[0],filters.at(-1));tail=ch.phaser.output;
        ch.boost=c.createBiquadFilter();ch.boost.type='lowshelf';ch.boost.frequency.value=95;tail.connect(ch.boost);tail=ch.boost;
      } else if(name==='chords') {
        ch.filter=c.createBiquadFilter();ch.filter.type='lowpass';ch.filter.Q.value=.75;tail.connect(ch.filter);tail=ch.filter;
        const delay=c.createDelay(.08);delay.delayTime.value=.017;this.lfo(delay.delayTime,.004,1.0);ch.chorus=this.effect(tail,delay);tail=ch.chorus.output;
      } else {
        const delay=c.createDelay(1), feedback=c.createGain();feedback.gain.value=.27;delay.connect(feedback).connect(delay);
        ch.delay=this.effect(tail,delay);ch.delayTime=delay.delayTime;tail=ch.delay.output;
      }
      tail.connect(output).connect(this.mix);this.channels[name]=ch;
    }
    for(const t of Object.keys(tracks)){
      const route=c.createGain();route.connect(this.channels[tonal.includes(t)?t:'drums'].input);this.routes[t]=route;
    }
    this.updateAll();
  }
  curve(amount) {const a=new Float32Array(1024);for(let i=0;i<a.length;i++){const x=i*2/(a.length-1)-1;a[i]=Math.tanh(x*amount)/Math.tanh(amount)}return a;}
  crushCurve(bits) { const a=new Float32Array(2048);for(let i=0;i<a.length;i++){const x=i*2/(a.length-1)-1;a[i]=Math.round(x*bits)/bits}return a;}
  effect(input,first,last=first) {
    const dry=this.c.createGain(),wet=this.c.createGain(),output=this.c.createGain();
    dry.gain.value=1;wet.gain.value=0;input.connect(dry).connect(output);input.connect(first);last.connect(wet).connect(output);return {dry,wet,output};
  }
  shaper(input,curve){const n=this.c.createWaveShaper();n.curve=curve; n.oversample='2x';return this.effect(input,n)}
  lfo(param,amount,rate){const o=this.c.createOscillator(),g=this.c.createGain();o.frequency.value=rate;g.gain.value=amount;o.connect(g).connect(param);o.start();}
  smooth(param,v){const t=this.c.currentTime;param.cancelScheduledValues(t);param.setTargetAtTime(v,t,.018);}
  blend(fx,amount){this.smooth(fx.dry.gain,1-amount*.72);this.smooth(fx.wet.gain,amount);}
  updateAll(){
    if(!this.c)return;
    const m=state.macro/100,g=clamp((m-.45)*1.8+state.y*.75);
    this.smooth(this.master.gain,this.running?.7*(state.master/100)**1.3:0);
    this.blend(this.masterDrive,Math.max(0,m-.12)*.65);
    this.blend(this.masterCrush,g*.38);
    this.smooth(this.filter.frequency,180*2**(state.x*6.8));
    this.smooth(this.filter.Q,.65+state.y*3);
    for(const name of groups){
      const s=state.instruments[name],ch=this.channels[name];
      this.smooth(ch.output.gain,s.on?ch.level:0);
      if(name==='drums'){
        this.blend(ch.drive,s.fx[0]? .22+.65*s.drive/100: .28*m*s.drive/100);
        this.blend(ch.crush,s.fx[1]?.58:0);
        this.blend(ch.reverb,s.reverb/100*.5);
      } else if(name==='bass'){
        this.blend(ch.crunch,clamp(s.crunch/100*.72+m*.22));
        this.blend(ch.phaser,s.fx[1]?.55:0);
        this.smooth(ch.boost.gain,s.fx[0]?7+4*s.sub/100:0);
      } else if(name==='chords'){
        this.smooth(ch.filter.frequency,220*2**(s.filter/100*5.7));
        this.blend(ch.chorus,s.fx[0]?.25+s.width/100*.45:0);
      } else {
        this.blend(ch.delay,s.fx[1]?s.mix/100*.7:0);
        this.smooth(ch.delayTime,60/state.bpm*.75);
      }
    }
    const anySolo=Object.values(state.solo).some(Boolean);
    for(const t of Object.keys(tracks)) this.smooth(this.routes[t].gain,!state.mute[t]&&(!anySolo||state.solo[t])?1:0);
  }
  async play(){
    if(this.running)return false;const id=++this.request;
    if(!this.c)this.init();
    await this.c.resume();if(id!==this.request)return false;
    this.running=true;this.pattern=state.selectedPattern;this.audiblePattern=this.pattern;this.bar=this.audibleBar=state.selectedBar;this.step=0;this.next=this.c.currentTime+.045;this.visual=[];this.queued=null;this.lastBass=null;
    this.updateAll();this.schedule();this.timer=setInterval(()=>this.schedule(),20);this.frame=requestAnimationFrame(()=>this.draw());return true;
  }
  stop(){
    ++this.request;this.running=false;clearInterval(this.timer);cancelAnimationFrame(this.frame);this.visual=[];this.queued=null;
    if(this.c){this.updateAll();const t=this.c.currentTime;for(const [s] of this.sources){try{s.stop(t+.025)}catch(_){}}for(const ch of Object.values(this.channels)){ch.pump.gain.cancelScheduledValues(t);ch.pump.gain.setValueAtTime(1,t);}}
    render();drawScope(null);
  }
  selectPattern(p){if(this.running){this.queued=p===this.pattern?null:p;}render();}
  schedule(){
    if(!this.running)return;
    const now=this.c.currentTime, until=now+this.lookAhead;
    if(this.next<now-.12)this.next=now+.012;
    while(this.next<until){
      if(this.step===0&&this.queued!==null){this.pattern=this.queued;this.queued=null;this.bar=0;}
      const dur=60/state.bpm/4;
      this.playStep(this.pattern,this.bar,this.step,this.next,dur);
      this.visual.push({pattern:this.pattern,bar:this.bar,step:this.step,time:this.next});
      this.next+=dur; // straight sixteenth grid of the supplied loop
      this.step=(this.step+1)%STEPS;if(this.step===0)this.bar=(this.bar+1)%BARS;
    }
  }
  draw(){
    if(!this.running)return;
    const now=this.c.currentTime;
    while(this.visual.length&&this.visual[0].time<=now){
      const e=this.visual.shift();this.audiblePattern=e.pattern;this.audibleBar=e.bar;this.audibleStep=e.step;
      if(state.follow&&state.selectedPattern===e.pattern)state.selectedBar=e.bar;
      render();
    }
    drawScope(this.analyser);this.frame=requestAnimationFrame(()=>this.draw());
  }
  track(s,nodes,pattern=this.pattern,bar=this.bar,track=null){
    this.sources.set(s,{pattern,bar,track});
    s.onended=()=>{this.sources.delete(s);try{s.disconnect();nodes.forEach(n=>n.disconnect())}catch(_){}};
  }
  silenceBar(p,b){if(!this.c)return;const t=this.c.currentTime;for(const [s,info] of this.sources)if(info.pattern===p&&info.bar===b){try{s.stop(t+.02)}catch(_){}}}
  envelope(dest,time,length,level,attack=.006,release=.065){
    const g=this.c.createGain();const end=time+Math.max(attack+.001,length);
    g.gain.setValueAtTime(.0001,time);g.gain.exponentialRampToValueAtTime(Math.max(.0001,level),time+attack);g.gain.setValueAtTime(Math.max(.0001,level),end);g.gain.exponentialRampToValueAtTime(.0001,end+release);g.connect(dest);return g;
  }
  osc(track,f,time,length,level,type='sine',opts={}){
    const c=this.c,o=c.createOscillator(),release=opts.release??.065,attack=opts.attack??.006;
    const g=this.envelope(this.routes[track],time,length,level,attack,release);o.type=type;if(opts.wave)o.setPeriodicWave(opts.wave);
    o.frequency.setValueAtTime(Math.max(20,opts.from??f),time);
    if(opts.from&&opts.glide>0)o.frequency.exponentialRampToValueAtTime(Math.max(20,f),time+Math.min(length,opts.glide));
    else o.frequency.setValueAtTime(Math.max(20,f),time);
    if(opts.detune)o.detune.value=opts.detune;
    const nodes=[g];let tail=o;
    if(opts.filter){const fl=c.createBiquadFilter();fl.type='lowpass';fl.Q.value=1.2;fl.frequency.setValueAtTime(Math.min(10000,f*opts.filter),time);fl.frequency.exponentialRampToValueAtTime(Math.max(120,Math.min(9000,f*4)),time+Math.max(.015,Math.min(length,.12)));tail.connect(fl);tail=fl;nodes.push(fl);}
    if(opts.pan&&c.createStereoPanner){const pan=c.createStereoPanner();pan.pan.value=opts.pan;tail.connect(pan);tail=pan;nodes.push(pan);}
    if(opts.fm){const mod=c.createOscillator(),depth=c.createGain();mod.frequency.value=f*2;depth.gain.setValueAtTime(f*opts.fm,time);depth.gain.exponentialRampToValueAtTime(Math.max(1,f*.20),time+Math.max(.02,length));mod.connect(depth).connect(o.frequency);mod.start(time);mod.stop(time+length+release+.02);this.track(mod,[depth],this.pattern,this.bar,track);}
    tail.connect(g);o.start(time);o.stop(time+Math.max(length,attack+.001)+release+.015);this.track(o,nodes,this.pattern,this.bar,track);
  }
  kick(time,v,punch){
    const c=this.c,o=c.createOscillator(),g=c.createGain();
    o.frequency.setValueAtTime(140+140*punch,time);o.frequency.exponentialRampToValueAtTime(49,time+.038+punch*.02);
    g.gain.setValueAtTime(.0001,time);g.gain.exponentialRampToValueAtTime(v*(.68+punch*.32),time+.003);g.gain.exponentialRampToValueAtTime(.0001,time+.19);
    o.connect(g).connect(this.routes.kick);o.start(time);o.stop(time+.20);this.track(o,[g],this.pattern,this.bar,'kick');
    if(!state.mute.kick&&state.instruments.drums.on&&(!Object.values(state.solo).some(Boolean)||state.solo.kick))for(const t of ['bass','chords']){
      const p=this.channels[t].pump.gain;p.cancelScheduledValues(time);p.setValueAtTime(.74-punch*.21,time);p.linearRampToValueAtTime(1,time+.13);
    }
  }
  drumNoise(track,time,len,level,cutoff,type='highpass'){
    const c=this.c,s=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();s.buffer=this.noise;f.type=type;f.frequency.value=Math.min(c.sampleRate*.44,cutoff);f.Q.value=.7;
    g.gain.setValueAtTime(.0001,time);g.gain.exponentialRampToValueAtTime(Math.max(.0001,level),time+.002);g.gain.exponentialRampToValueAtTime(.0001,time+len);
    s.connect(f).connect(g).connect(this.routes[track]);s.start(time,Math.random()*.65);s.stop(time+len+.005);this.track(s,[f,g],this.pattern,this.bar,track);
  }
  playStep(pattern,bar,i,time,dur){
    const rows=state.banks[pattern][bar], get=t=>rows[t][i]?.on?rows[t][i]:null;
    const s=state.instruments,m=state.macro/100,g=clamp(Math.max(0,(m-.38)*1.3)+state.y*.8),h=harmony[bar];
    const kick=get('kick'),clap=get('clap'),hat=get('hat'),oh=get('openHat');
    if(kick)this.kick(time,kick.velocity,s.drums.punch/100);
    if(clap){this.drumNoise('clap',time,.095,.26*clap.velocity,1800,'bandpass');this.drumNoise('clap',time+.013,.065,.12,2600,'bandpass');}
    if(hat)this.drumNoise('hat',time,.039,.16*hat.velocity,7000);
    if(oh)this.drumNoise('openHat',time,.14,.16*oh.velocity,6000);
    if(hat&&g>.2&&chance(g*.45))this.drumNoise('hat',time+dur*.5,.023,.11,8400);
    const bass=get('bass');
    if(bass){
      // Low/Mid/High = root below, root, octave above (floor is audible).
      const f=h.root*2*2**bass.reg,sub=s.bass.sub/100,crunch=s.bass.crunch/100;
      const from=this.lastBass??f;
      this.osc('bass',f,time,dur*bass.length,.30*bass.velocity,'sawtooth',{filter:5+crunch*18+m*6,from,glide:s.bass.glide/100*.115});
      this.osc('bass',Math.max(28,f/2),time,dur*bass.length,.22*bass.velocity*(.25+sub*1.3+(s.bass.fx[0]?.65:0)),'sine',{from:Math.max(28,from/2),glide:s.bass.glide/100*.115});
      this.lastBass=f;
    }
    const chords=get('chords');
    if(chords){
      const stutter=s.chords.fx[1]||chance(g*.58), repeats=stutter?(g>.65?4:2):1;
      const len=stutter?dur/repeats*.58:dur*chords.length, det=s.chords.detune/100*28, width=s.chords.width/100;
      for(let r=0;r<repeats;r++)for(let j=0;j<3;j++){
        const f=h.chord[j]*2**chords.reg,t=time+r*dur/repeats,level=(chords.pad?.05:.095)*chords.velocity;
        this.osc('chords',f,t,len,level,'triangle',{detune:-det,pan:-width*.85,attack:chords.pad&&!stutter?.055:.007,release:stutter?.02:.09});
        this.osc('chords',f,t,len,level*.65,'sawtooth',{detune:det,pan:width*.85,filter:8,release:stutter?.02:.09});
      }
    }
    const mel=get('melody');
    if(mel){
      const fx=s.melody,glitch=clamp(fx.glitch/100+g*.85),repeats=chance(glitch*.79)?(glitch>.72?4:2):1;
      let f=mel.hz*2**mel.reg;
      if(fx.fx[0])f*=2**(fx.pitch/12);
      for(let r=0;r<repeats;r++){
        const offset=r*dur/repeats, pitch=f*(r&&chance(glitch*.65)?choose([.5,2,1]):1);
        const length=repeats===1?dur*mel.length*.78:dur/repeats*.62;
        this.osc('melody',pitch,time+offset,length,.34*mel.velocity*(1-r*.13),'sine',{wave:this.leadWave,fm:m>.25?m*1.7:0,release:repeats>1?.025:.06});
        if(m>.2)this.osc('melody',pitch*2,time+offset,Math.min(length,.085),.052*mel.velocity*m,'triangle',{release:.04});
      }
    }
  }
}

/* UI: all displayed controls manipulate the same state used by the audio clock. */
const engine=new SynthEngine(), steps=$$('.step'), patternButtons=$$('.pattern-button'), barButtons=$$('.bar-button');
const selectedRows=()=>state.banks[state.selectedPattern][state.selectedBar];
const regName={'-1':'Low','0':'Mid','1':'High'},regShort={'-1':'L','0':'M','1':'H'};
function pressed(el,b){el.setAttribute('aria-pressed',String(!!b));}
function announce(s){$('#status').textContent=s;}
function render(){
  const rows=selectedRows();
  steps.forEach(btn=>{
    const t=btn.dataset.track,i=+btn.dataset.step,n=rows[t][i],on=!!n?.on;
    pressed(btn,on);
    if(tonal.includes(t)){
      btn.dataset.register=n?.reg??0;btn.textContent=on?regShort[n.reg]:'';
      btn.setAttribute('aria-label',tracks[t]+', step '+(i+1)+(on?', '+regName[n.reg]+' register':', off'));
      btn.title=tracks[t]+' '+(i+1)+(on?' · '+regName[n.reg]:' · off');
    }
    btn.classList.toggle('current',engine.running&&engine.audiblePattern===state.selectedPattern&&engine.audibleBar===state.selectedBar&&engine.audibleStep===i);
    btn.classList.toggle('silenced',state.mute[t]||(Object.values(state.solo).some(Boolean)&&!state.solo[t]));
  });
  patternButtons.forEach((b,i)=>{
    pressed(b,i===state.selectedPattern);b.dataset.playing=String(engine.running&&engine.audiblePattern===i);
    b.dataset.queued=String(engine.running&&(engine.queued===i||(engine.pattern===i&&engine.audiblePattern!==i)));
  });
  barButtons.forEach((b,i)=>{pressed(b,i===state.selectedBar);b.dataset.playing=String(engine.running&&engine.audiblePattern===state.selectedPattern&&engine.audibleBar===i)});
  pressed($('#follow'),state.follow);pressed($('.play'),engine.running);
  $$('.register').forEach(b=>pressed(b,+b.dataset.register===state.registers[b.dataset.track]));
  $$('.mini-pill[data-mode]').forEach(b=>pressed(b,state[b.dataset.mode][b.dataset.track]));
  const status=engine.running?'Playing '+patternNames[engine.audiblePattern]+' · Bar '+(engine.audibleBar+1)+(engine.queued!==null?' → '+patternNames[engine.queued]:''):patternNames[state.selectedPattern]+' · Bar '+(state.selectedBar+1);
  if($('#pattern-status').textContent!==status)$('#pattern-status').textContent=status;
}
function paintRange(el){
  const p=100*(+el.value-+el.min)/(+el.max-+el.min);
  el.style.setProperty('--fill',p+'%');el.style.setProperty('--fill-offset',p===0||p===100?0:.5-p/100);
}
$$('.range').forEach(paintRange);
$('#masterVolume').addEventListener('input',e=>{state.master=+e.target.value;$('#masterValue').value=state.master+'%';paintRange(e.target);engine.updateAll()});
$('#bpm').addEventListener('input',e=>{state.bpm=+e.target.value;$('#bpmValue').value=state.bpm;paintRange(e.target);engine.updateAll()});
$('#overdose').addEventListener('input',e=>{
  state.macro=+e.target.value;const stage=state.macro<34?'POP':state.macro<67?'OVERDRIVE':'GLITCH';
  $('#macroStage').value=stage+' · '+state.macro+'%';paintRange(e.target);
  document.documentElement.style.setProperty('--heat',state.macro/100);engine.updateAll();
});
patternButtons.forEach(btn=>btn.addEventListener('click',()=>{
  state.selectedPattern=+btn.dataset.pattern;state.selectedBar=0;state.follow=true;engine.selectPattern(state.selectedPattern);render();
}));
barButtons.forEach(btn=>btn.addEventListener('click',()=>{state.selectedBar=+btn.dataset.bar;state.follow=false;render()}));
$('#follow').addEventListener('click',()=>{state.follow=!state.follow;if(state.follow&&engine.running&&engine.audiblePattern===state.selectedPattern)state.selectedBar=engine.audibleBar;render()});
$('#clear').addEventListener('click',()=>{
  engine.silenceBar(state.selectedPattern,state.selectedBar);state.banks[state.selectedPattern][state.selectedBar]=emptyBar();render();announce('Selected bar cleared');
});
$('#restore').addEventListener('click',()=>{
  state.banks[state.selectedPattern]=preset(state.selectedPattern);render();announce('Selected pattern restored');
});
$('#randomize').addEventListener('click',()=>{
  const p=state.selectedPattern,bank=preset(p);
  bank.forEach((r,b)=>{
    for(const t of Object.keys(tracks))for(let i=0;i<STEPS;i++){
      if(t==='kick'&&i%4===0||t==='clap'&&(i===4||i===12))continue;
      if(r[t][i]&&chance(.17))r[t][i]=null;
      else if(!r[t][i]&&chance(t==='hat'?.28:.13))r[t][i]=newCell(t,b,i);
      if(r[t][i]&&tonal.includes(t)&&chance(.24))r[t][i].reg=choose([-1,0,1]);
    }
  });
  state.banks[p]=bank;render();announce('Four-bar variation generated');
});
$('.sequencers').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const t=b.dataset.track;
  if(b.classList.contains('step')){
    const row=selectedRows()[t],i=+b.dataset.step,n=row[i],reg=state.registers[t]??0;
    if(n?.on&&(!tonal.includes(t)||n.reg===reg))n.on=false;
    else if(n){n.on=true;n.reg=reg}
    else row[i]={...newCell(t,state.selectedBar,i),reg};
    render();
  }else if(b.classList.contains('register')){state.registers[t]=+b.dataset.register;render();}
  else if(b.dataset.mode){const mode=b.dataset.mode;state[mode][t]=!state[mode][t];engine.updateAll();render();}
  else if(b.classList.contains('mutate')){
    const row=selectedRows()[t], notes=row.map((n,i)=>n?.on?i:-1).filter(i=>i>=0);
    if(!notes.length){row[0]=newCell(t,state.selectedBar,0);row[0].reg=1}
    else {
      const i=choose(notes),n=row[i];n.reg=n.reg===1?-1:n.reg+1;
      // One subtle register change; additionally nudge an eligible onset.
      const j=notes.at(-1),dest=j+1;
      if(chance(.45)&&dest<16&&!row[dest]?.on){row[dest]=row[j];row[j]=null}
    }
    render();announce(tracks[t]+' mutated in current bar');
  }
});
$('#mixer').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const card=b.closest('.instrument-card'),s=state.instruments[card.dataset.instrument];
  if(b.classList.contains('instrument-button')){s.on=!s.on;pressed(b,s.on)}
  else if(b.dataset.fx!==undefined){const i=+b.dataset.fx;s.fx[i]=!s.fx[i];pressed(b,s.fx[i])}engine.updateAll();
});
$('#mixer').addEventListener('input',e=>{
  const i=e.target;if(!i.matches('[data-param]'))return;
  state.instruments[i.closest('.instrument-card').dataset.instrument][i.dataset.param]=+i.value;
  i.nextElementSibling.value=(i.dataset.param==='pitch'&&+i.value>0?'+':'')+i.value+i.dataset.unit;paintRange(i);engine.updateAll();
});
const xy=$('#xyPad');
function setXY(x,y){
  state.x=clamp(x);state.y=clamp(y);
  // Keep the star within the glass panel, even at extreme values.
  $('#xyCursor').style.left=(4+state.x*92)+'%';$('#xyCursor').style.top=(96-state.y*92)+'%';
  $('#xyFilter').value=Math.round(state.x*100)+'%';$('#xyGlitch').value=Math.round(state.y*100)+'%';
  xy.setAttribute('aria-label','XY pad. Filter '+Math.round(state.x*100)+'%, Glitch '+Math.round(state.y*100)+'%. Arrow keys adjust; Home resets.');
  engine.updateAll();
}
function padEvent(e){const r=xy.getBoundingClientRect();setXY((e.clientX-r.left)/r.width,1-(e.clientY-r.top)/r.height)}
xy.addEventListener('pointerdown',e=>{e.preventDefault();xy.focus();xy.setPointerCapture(e.pointerId);padEvent(e)});
xy.addEventListener('pointermove',e=>{if(xy.hasPointerCapture(e.pointerId))padEvent(e)});
xy.addEventListener('keydown',e=>{
  const step=e.shiftKey?.15:.05,delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,step],ArrowDown:[0,-step]};
  if(e.key==='Home'){e.preventDefault();setXY(1,0)}else if(delta[e.key]){e.preventDefault();setXY(state.x+delta[e.key][0],state.y+delta[e.key][1])}
});
$('#xyReset').addEventListener('click',()=>setXY(1,0));
setXY(1,0);

const canvas=$('#scope'), ctx=canvas.getContext('2d'), peakFill=$('#peakFill'), peakOut=$('#peak');
let peakHold=0, waveData=null;
function drawScope(analyser){
  const W=canvas.width,H=canvas.height;
  ctx.clearRect(0,0,W,H);ctx.lineWidth=1;ctx.strokeStyle='rgba(50,31,52,.18)';
  ctx.beginPath();for(let i=0;i<=8;i++){let x=i*W/8;ctx.moveTo(x,0);ctx.lineTo(x,H)}for(let j=0;j<=4;j++){let y=j*H/4;ctx.moveTo(0,y);ctx.lineTo(W,y)}ctx.stroke();
  let peak=0;
  if(analyser){
    if(!waveData||waveData.length!==analyser.fftSize)waveData=new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(waveData);for(const v of waveData)peak=Math.max(peak,Math.abs(v));
  }
  ctx.strokeStyle='#c42478';ctx.lineWidth=2.6;ctx.shadowColor='#f15eaa';ctx.shadowBlur=5;ctx.beginPath();
  for(let x=0;x<W;x++){
    const sample=analyser?waveData[Math.floor(x*(waveData.length-1)/(W-1))]:0;
    const y=clamp(H/2-sample*H*.49,2,H-2);if(x===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.stroke();ctx.shadowBlur=0;
  peakHold=analyser?Math.max(peak,peakHold*.90):0;
  const db=20*Math.log10(Math.max(peakHold,.00001));
  peakOut.value=peakHold>.0001?db.toFixed(0)+' dB':'−∞ dB';
  peakFill.style.width=peakHold>.0001?clamp((db+48)/48)*100+'%':'0%';
}
let pending=false,playToken=0;
$('.play').addEventListener('click',async()=>{
  if(pending||engine.running)return;pending=true;const id=++playToken;
  try{await engine.play();render();announce('Playing')}
  catch(e){console.error(e);engine.stop();announce('Audio could not start');alert('Could not start audio. Please use a browser with Web Audio support.')}
  finally{if(id===playToken)pending=false;}
});
$('.stop').addEventListener('click',()=>{++playToken;pending=false;engine.stop();announce('Stopped')});
window.addEventListener('pagehide',()=>engine.stop());
drawScope(null);render();
