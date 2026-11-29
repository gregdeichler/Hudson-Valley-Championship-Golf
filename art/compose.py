# Python mirror of the game's runtime composer, for previews.
import json, colorsys
from PIL import Image
def load_sheet(name):
    im=Image.open(f'out/{name}.png').convert('RGBA'); meta=json.load(open(f'out/{name}.json'))
    return {k:im.crop((v['frame']['x'],v['frame']['y'],v['frame']['x']+v['frame']['w'],v['frame']['y']+v['frame']['h'])) for k,v in meta['frames'].items()}
BODIES=load_sheet('golfer_bodies'); HEADS=load_sheet('golfer_heads')
def hx(h): h=h.lstrip('#'); return tuple(int(h[i:i+2],16) for i in (0,2,4))
def toward(h, target, amt):
    d=((target-h+540)%360)-180
    return (h+max(-abs(d),min(abs(d),amt))*(1 if d>0 else -1))%360
def ramp(base):
    r,g,b=[c/255 for c in hx(base)]; h,l,s=colorsys.rgb_to_hls(r,g,b); h*=360
    def mk(L,S,H): rr,gg,bb=colorsys.hls_to_rgb((H%360)/360,max(0,min(1,L)),max(0,min(1,S))); return (round(rr*255),round(gg*255),round(bb*255))
    return [mk(l*0.42,s*1.1,toward(h,250,18)), mk(l*0.72,s*1.05,toward(h,250,9)), mk(l,s,h), mk(l+(1-l)*0.3,s*0.9,toward(h,60,8))]
def skin_ramp(base):
    r,g,b=[c/255 for c in hx(base)]; h,l,s=colorsys.rgb_to_hls(r,g,b); h*=360
    def mk(L,S,H): rr,gg,bb=colorsys.hls_to_rgb((H%360)/360,max(0,min(1,L)),max(0,min(1,S))); return (round(rr*255),round(gg*255),round(bb*255))
    return [mk(l*0.45,s*0.55,toward(h,10,6)), mk(l*0.8,s*0.95,toward(h,10,4)), mk(l,s,h), mk(l+(1-l)*0.35,s*0.85,h)]
def recolor(im, look):
    rmap={}
    for i,col in enumerate(skin_ramp(look['skin'])): rmap[(0xf1, i*16, 0xa5)]=col
    mats={2:look['shirt'],3:look['pants'],4:look['hair'],5:(look.get('hat') or {}).get('color',look['shirt'])}
    for m,c in mats.items():
        for i,col in enumerate(ramp(c)): rmap[(0xf0+m, i*16, 0xa5)]=col
    shirt=ramp(look['shirt']); rmap[(0xf6,0x20,0xa5)]=hx(look['collar']) if look.get('collar') else shirt[3]
    px=im.load(); W,H=im.size
    pants_shadow=ramp(look['pants'])[1]
    for y in range(H):
        for x in range(W):
            r,g,b,a=px[x,y]
            if a and (r,g,b) in rmap:
                c=rmap[(r,g,b)]
                if look.get('plaid') and r==0xf3 and g==0x20 and (x+y)%2==0: c=pants_shadow
                px[x,y]=c+(255,)
    return im
def compose(look, pose):
    hat=(look.get('hat') or {}).get('style','none')
    face='t' if pose=='finish' else 'f'
    body=BODIES[f"body_{look['build']}_{pose}"]; head=HEADS[f"head_{look['hairStyle']}_{look['facial']}_{hat}_{face}"]
    fr=Image.new('RGBA',(30,32),(0,0,0,0))
    fr.alpha_composite(body,(7,7)); fr.alpha_composite(head,(7,5))
    if pose=='top': fr.alpha_composite(body.crop((0,0,16,8)),(7,7))
    return recolor(fr, look)
