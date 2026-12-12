import assert from 'node:assert/strict'
import React,{act} from 'react'
import {parseHTML} from 'linkedom'
import {createRoot} from 'react-dom/client'
import {useAfterFirstDraw} from '../src/hooks/useAfterFirstDraw'
const {window}=parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis,{window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true})
const root=createRoot(window.document.querySelector('#root')!)
function Probe({ready}:{ready:boolean}){return React.createElement('span',null,String(useAfterFirstDraw(ready)))}
const render=(ready:boolean)=>act(async()=>root.render(React.createElement(React.Fragment,null,React.createElement(Probe,{ready}),React.createElement(Probe,{ready}))))
let requests=0
const actual=()=>window.document.querySelector('#root')?.textContent
await render(true);assert.equal(actual(),'truetrue','browser/old native shell: ordinary ready')
Object.assign(window,{NewsNookNative:{requestAfterFirstDraw(){requests++}}})
await render(false);assert.equal(requests,0)
await render(true);assert.equal(requests,1,'all background consumers share one native request');assert.equal(actual(),'falsefalse')
await act(async()=>window.dispatchEvent(new window.Event('newsnook:after-first-draw')))
assert.equal(actual(),'truetrue')
await act(async()=>root.unmount())
console.log('Optional background admission: old shell, pending, one request, native acknowledgement.')
