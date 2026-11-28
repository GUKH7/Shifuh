"use client";

import { useState } from "react";
import { Gift, Home, ShoppingBag, UserRound, Search, Plus } from "lucide-react";
import type { StorefrontTheme } from "@/features/storefront/types";
import { formatMoney, getContrastTextColor, getReadableBrandColor } from "@/features/storefront/format";

type PreviewProduct = { id: string; name: string; description: string | null; price: number; image_url: string | null };
type Props = { theme: StorefrontTheme; name: string; primaryColor: string; logoUrl: string; banners: string[]; headline: string; subheadline: string; products: PreviewProduct[]; categories: {id: string; name: string}[] };

export function StorefrontCustomizationPreview({theme, name, primaryColor, logoUrl, banners, headline, subheadline, products, categories}: Props) {
  const [bannerIndex, setBannerIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const banner = banners[bannerIndex % Math.max(banners.length, 1)] || "";
  const hasImage = (url: string | null) => Boolean(url && !failedImages.includes(url));
  const foreground = getReadableBrandColor(primaryColor);
  const sample = products.length ? products.slice(0, 4) : [{id:"example",name:"Produto de exemplo",description:"Adicione seus produtos no cardápio.",price:19.9,image_url:null}];
  const height = theme.banner_size === "compact" ? 108 : theme.banner_size === "large" ? 210 : 155;
  return (
    <div data-customization-preview className="mx-auto mt-4 max-w-[390px] overflow-hidden rounded-[26px] border border-gray-200 shadow-sm" style={{backgroundColor:theme.background_color}}>
      <div className="flex items-center gap-3 border-b bg-white p-3">
        {theme.show_logo && <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl font-bold" style={{backgroundColor:primaryColor,color:getContrastTextColor(primaryColor)}}>{hasImage(logoUrl) ? <img src={logoUrl} alt="Logo da loja" className="size-full object-cover" onError={()=>setFailedImages((items)=>[...items,logoUrl])}/> : (name || "L").charAt(0)}</span>}
        <div className="min-w-0 flex-1"><p className="break-words text-base font-bold text-gray-950">{name || "Sua loja"}</p><p className="text-xs text-gray-600">Prévia ilustrativa {theme.show_reviews && "· ★ 5,0"}</p></div><UserRound size={19} style={{color:foreground}}/>
      </div>
      <div className="space-y-3 p-3">
        {theme.show_banners && <div data-preview-banner className="relative flex flex-col justify-end overflow-hidden rounded-2xl p-3 text-white" style={{minHeight:height,background:"linear-gradient(135deg, "+primaryColor+", "+theme.contrast_color+")"}}>
          {hasImage(banner) && <img src={banner} alt="Banner da loja" className="absolute inset-0 size-full object-cover" onError={()=>setFailedImages((items)=>[...items,banner])}/>}
          <div className={"relative z-10 rounded-xl bg-black/45 p-2 "+(theme.hero_style==="split"?"text-right":"")}>
            {theme.show_promo_badge && theme.promo_text && <p className="text-xs">{theme.promo_text}</p>}
            {theme.banner_show_text!==false && <><p className="break-words text-lg font-bold">{headline || name || "Sua loja"}</p>{subheadline && <p className="break-words text-xs">{subheadline}</p>}</>}
            {theme.banner_show_action!==false && (theme.banner_product_links?.[banner] || theme.banner_category_id) && <span className="mt-2 inline-block rounded-lg bg-white px-2 py-1 text-xs font-bold text-gray-900">Ver {theme.banner_product_links?.[banner]?"produto":"categoria"}</span>}
          </div>
          {banners.length>1 && <div className="relative mt-2 flex justify-center gap-1">{banners.map((url,index)=><button type="button" key={url+index} aria-label={"Prévia do banner "+(index+1)} aria-pressed={index===bannerIndex%banners.length} onClick={()=>setBannerIndex(index)} className="min-h-9 min-w-9 rounded-full bg-black/40 text-xs font-bold">{index+1}</button>)}</div>}
        </div>}
        {theme.show_benefits_discovery!==false && <div className="flex items-center gap-2 rounded-xl bg-white p-3 text-xs font-bold" style={{color:foreground}}><Gift size={17}/> Benefícios (se disponíveis)</div>}
        {theme.show_promotion_discovery!==false && <p className="rounded-xl bg-white p-3 text-xs text-gray-700">Promoções ativas (se disponíveis)</p>}
        <div className="flex items-center gap-2 rounded-xl border bg-white p-3 text-xs text-gray-500"><Search size={16}/> Buscar no cardápio</div>
        <div className="flex gap-1 overflow-hidden">{(categories.length?categories.slice(0,3):[{id:"example",name:"Cardápio"}]).map((category,i)=><span key={category.id} className={"min-w-0 truncate px-2 py-2 text-xs font-bold "+(theme.category_style==="pill"?"rounded-full":"border-b-2")} style={i===0?{backgroundColor:primaryColor,color:getContrastTextColor(primaryColor)}:{color:"#374151",backgroundColor:"#fff"}}>{category.name}</span>)}</div>
        {theme.show_featured_section && <p className="rounded-lg bg-white p-2 text-xs font-bold" style={{color:foreground}}>Destaques · quando houver produtos elegíveis</p>}
        <div className={"grid gap-2 "+(theme.catalog_layout==="list"?"grid-cols-1":"grid-cols-2")}>
          {sample.map(p=><article key={p.id} className={"min-w-0 rounded-xl bg-white p-3 "+(!hasImage(p.image_url)?"col-span-full ":"")+(theme.card_style==="outline"?"border-2 border-gray-200":theme.card_style==="elevated"?"shadow-md":"border border-gray-100")}>{hasImage(p.image_url) && <img src={p.image_url!} alt={p.name} className="mb-2 aspect-video w-full rounded-lg object-cover" onError={()=>setFailedImages(items=>[...items,p.image_url!])}/>}<p className="break-words text-sm font-bold">{p.name}</p><p className="mt-1 line-clamp-2 break-words text-xs text-gray-600">{p.description}</p><div className="mt-2 flex items-center justify-between gap-2"><span className="text-sm font-bold" style={{color:foreground}}>{formatMoney(Number(p.price)||0)}</span><Plus size={18} style={{color:foreground}}/></div></article>)}
        </div>
      </div>
      <div className="flex justify-around gap-1 border-t bg-white p-3 text-[10px] font-bold" style={{color:foreground}}><span className="flex flex-col items-center"><Home size={18}/>Cardápio</span>{theme.show_benefits_discovery!==false && <span className="flex flex-col items-center"><Gift size={18}/>Benefícios</span>}<span className="flex flex-col items-center"><ShoppingBag size={18}/>Sacola</span><span className="flex flex-col items-center"><UserRound size={18}/>Conta</span></div>
    </div>
  );
}
