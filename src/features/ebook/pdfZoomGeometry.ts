export type PdfZoomAnchor={section:number;u:number;v:number;x:number;y:number}
export type PdfBox={left:number;top:number;width:number;height:number}
type Bounds={left:number;right:number;top:number;bottom:number}
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
export const PDF_ZOOM_EDGE_RATE=.28

/** Page position under a moving pinch focus, constrained by the final scroller bounds. */
export function zoomPreviewOrigin(anchor:PdfZoomAnchor,width:number,height:number,bounds:Bounds){
  return {x:clamp(anchor.x-anchor.u*width,bounds.left,bounds.right),
    y:clamp(anchor.y-anchor.v*height,bounds.top,bounds.bottom)}
}

/** Page point stays at the same reading-area position when layout replaces the preview. */
export function zoomScrollTarget(anchor:PdfZoomAnchor,box:PdfBox,range:{x:number;y:number;width:number;height:number}){
  return {x:clamp(range.x+box.left+box.width*anchor.u-anchor.x,0,range.width),
    y:clamp(range.y+box.top+box.height*anchor.v-anchor.y,0,range.height)}
}
