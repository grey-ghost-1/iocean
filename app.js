'use strict'
const pick=document.querySelector('#pick')
const out=document.querySelector('#out')
function statusLine(text){document.querySelector('#status').textContent=text}
function list(rows){
 out.replaceChildren()
 if(!rows.length)out.textContent='No results to display.'
 for(const row of rows){
 const div=document.createElement('div')
 div.className='row'
 row.forEach((text,i)=>{
 const tag=document.createElement(['small','strong','span'][i])
 tag.textContent=text
 div.append(tag)
 })
 out.append(div)
 }
}
const locations = {
    pacific: [[18,-155],[3,-118],[-18,-143],[39,-161]],
    atlantic: [[27,-48],[38,-59],[6,-30],[-22,-26]],
    indian: [[-10,74],[-26,85],[-27,55],[4,81]],
    southern: [[-61,-43],[-55,17],[-57,91],[-62,151]],
    arctic: [[75,3],[71,-4],[77,27],[74,-20]]
  };
const tone=document.querySelector('#tone')
function draw(){
 const hz=Number(tone.value)
 const signal=signalCore.analyze({rate:8192,length:4096,mode:'audio',sample:i=>0.5*Math.sin(2*Math.PI*hz*i/8192)})
 statusLine(pick.value+' · Measured peak '+signal.peakHz+' Hz')
 list(locations[pick.value.toLowerCase()].map(([a,b],i)=>['Point 0'+(i+1),Math.abs(a)+'° '+(a<0?'S':'N'),Math.abs(b)+'° '+(b<0?'W':'E')]))
}
pick.onchange=tone.oninput=draw;draw()
