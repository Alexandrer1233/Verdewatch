// Order endpoint, SEO product routes, sitemap and static assets.
const esc=s=>String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const decode=s=>String(s||"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");
const tag=(xml,name)=>decode((xml.match(new RegExp("<"+name+"(?:\s[^>]*)?>([\s\S]*?)</"+name+">","i"))||[])[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").trim());
const slug=s=>s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,58);
export default {
 async fetch(request,env){
  const url=new URL(request.url),path=url.pathname;
  if(path==="/remove-background"&&request.method==="GET"){
   const source=url.searchParams.get("url");
   let imageUrl;
   try{imageUrl=new URL(source)}catch{return new Response("Invalid image URL",{status:400})}
   if(imageUrl.protocol!=="https:"||!["abertime.com.ua","www.abertime.com.ua"].includes(imageUrl.hostname))return new Response("Image host not allowed",{status:403});
   if(!env.CUTOUTLABS_API_KEY)return new Response("Background removal API key is not configured",{status:503});
   const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(imageUrl.toString()));
   const cacheId=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
   const cacheKey=new Request(url.origin+"/__background-cache/"+cacheId);
   const cache=caches.default;
   const cached=await cache.match(cacheKey);
   if(cached){
    const headers=new Headers(cached.headers);headers.set("X-Background-Cache","HIT");
    return new Response(cached.body,{status:cached.status,headers});
   }
   const original=await fetch(imageUrl.toString(),{headers:{"Accept":"image/avif,image/webp,image/png,image/jpeg,*/*"}});
   if(!original.ok)return new Response("Source image unavailable",{status:502});
   const contentType=(original.headers.get("content-type")||"").split(";")[0].toLowerCase();
   if(!["image/jpeg","image/png","image/webp"].includes(contentType))return new Response("Unsupported source image type",{status:415});
   const declaredSize=Number(original.headers.get("content-length")||0);
   if(declaredSize>12*1024*1024)return new Response("Source image is too large",{status:413});
   const sourceBytes=await original.arrayBuffer();
   if(sourceBytes.byteLength>12*1024*1024)return new Response("Source image is too large",{status:413});
   const extension=contentType==="image/jpeg"?"jpg":contentType==="image/webp"?"webp":"png";
   const form=new FormData();
   form.append("image_file",new Blob([sourceBytes],{type:contentType}),"watch."+extension);
   form.append("size","auto");
   form.append("format","png");
   const result=await fetch("https://api.cutoutlabs.com/v1.0/removebg",{
    method:"POST",
    headers:{"X-Api-Key":env.CUTOUTLABS_API_KEY,"Accept":"image/png"},
    body:form
   });
   if(!result.ok){const errorBody=await result.text().catch(()=>"");return new Response("Cutout Labs API error "+result.status+": "+errorBody.slice(0,700),{status:502,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"}});}
   const resultType=(result.headers.get("content-type")||"").toLowerCase();
   if(!resultType.includes("image/png"))return new Response("Cutout Labs did not return a PNG image",{status:502});
   const bytes=await result.arrayBuffer();
   const response=new Response(bytes,{headers:{"Content-Type":"image/png","Cache-Control":"public, max-age=31536000, immutable","X-Content-Type-Options":"nosniff","X-Background-Cache":"MISS"}});
   await cache.put(cacheKey,response.clone());
   return response;
  }
  if(path==="/image-proxy"&&request.method==="GET"){
   const source=url.searchParams.get("url");
   let imageUrl;
   try{imageUrl=new URL(source)}catch{return new Response("Invalid image URL",{status:400})}
   if(imageUrl.protocol!=="https:"||!["abertime.com.ua","www.abertime.com.ua"].includes(imageUrl.hostname))return new Response("Image host not allowed",{status:403});
   const upstream=await fetch(imageUrl.toString(),{headers:{"Accept":"image/avif,image/webp,image/png,image/jpeg,*/*"}});
   if(!upstream.ok)return new Response("Image unavailable",{status:502});
   const type=upstream.headers.get("content-type")||"";
   if(!type.startsWith("image/"))return new Response("Not an image",{status:415});
   return new Response(upstream.body,{headers:{"Content-Type":type,"Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}});
  }
  if(path==="/order"){
   if(request.method!=="POST")return Response.json({ok:false},{status:405});
   const d=await request.json().catch(()=>null),order=typeof d?.order==="string"?d.order.trim():"";
   if(!order||order.length>4000||d.website)return Response.json({ok:false},{status:400});
   const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:env.CHAT_ID,text:"Нове замовлення\n\n"+order})});
   return Response.json({ok:r.ok},{status:r.ok?200:502});
  }
  if(path==="/robots.txt")return new Response("User-agent: *\nAllow: /\nSitemap: "+url.origin+"/sitemap.xml",{headers:{"Content-Type":"text/plain; charset=utf-8"}});
  if(path==="/sitemap.xml"&&request.method==="GET"){
   const feed=await env.ASSETS.fetch(new URL("/feed.xml",url.origin));
   if(!feed.ok)return new Response("Feed unavailable",{status:503});
   const xml=await feed.text(),items=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m=>{const x=m[1],name=tag(x,"name"),code=tag(x,"vendorCode");return name&&code?`<url><loc>${esc(url.origin+"/watch/"+code)}</loc></url>`:""}).join("");
   return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${url.origin}/</loc></url>${items}</urlset>`,{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"public, max-age=1800"}});
  }
  if(path.startsWith("/watch/")&&request.method==="GET"){
   const slugPart=decodeURIComponent(path.split("/").pop()||""),code=(slugPart.match(/(\d{4}-\d{4})$/)||[])[1];
   const [feedRes,pageRes]=await Promise.all([env.ASSETS.fetch(new URL("/feed.xml",url.origin)),env.ASSETS.fetch(new URL("/index.html",url.origin))]);
   if(!pageRes.ok)return pageRes;
   let title="Годинник — Verde Watch",description="Перегляньте характеристики та замовте годинник у Verde Watch.",image=url.origin+"/favicon.svg",price="",brand="Verde Watch",availability="https://schema.org/InStock";
   if(feedRes.ok&&code){
    const xml=await feedRes.text(),item=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m=>m[1]).find(x=>tag(x,"vendorCode")===code);
    if(item){const name=tag(item,"name"),p=tag(item,"price"),vendor=tag(item,"vendor"),photo=tag(item,"image"),available=tag(item,"available")==="true";
      title=name+" — купити в Verde Watch";description=(vendor?vendor+". ":"")+"Характеристики, фото та ціна "+p+" грн. Оплата при отриманні.";if(photo)image=photo;if(p)price=p;if(vendor)brand=vendor;if(!available)availability="https://schema.org/OutOfStock";
    }
   }
   const canonical=url.origin+path,structured=JSON.stringify({"@context":"https://schema.org","@type":"Product","name":title.replace(" — купити в Verde Watch",""),"description":description,"image":[image],"brand":{"@type":"Brand","name":brand},"sku":code||"","offers":{"@type":"Offer","url":canonical,"priceCurrency":"UAH","price":price||"0","availability":availability}});
   let html=await pageRes.text();
   const meta=`<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}"><meta property="og:type" content="product"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${structured.replace(/</g,"\u003c")}</script>`;
   html=html.replace(/<title>[\s\S]*?<\/title>/i,meta);
   return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=300"}});
  }
  return env.ASSETS.fetch(request);
 }
};
