import { describe, expect, it } from 'vitest';
import { parseBrandShowcase } from '../../../apps/web/src/lib/server/website-evidence.ts';
const source='https://hoka.com/products/shoes';
describe('Verified brand product showcases', () => {
  it('prefers distinct products to alternate images and preserves their official sources', () => {
    const result=parseBrandShowcase({ url: source, metadata: { title:'HOKA',jsonLd:[
      { '@type':'Product',name:'Clifton',url:source+'/clifton',image:['https://cdn.example.com/a.jpg','https://cdn.example.com/b.jpg'] },
      { '@type':'Product',name:'Bondi',url:source+'/bondi',image:'https://cdn.example.com/c.jpg' },
    ] } },source,'hoka.com');
    expect(result?.products.map(p=>p.title)).toEqual(['Clifton','Bondi']);
  });
  it('rejects ad, social, logo and editorial images as product content', () => {
    const result=parseBrandShowcase({url:source,metadata:{title:'HOKA',image:'https://cdn.example.com/campaign.jpg'},parsed:{data:{products:[
      { title:'Article',source:'/blogs/news/article',image:'https://cdn.example.com/article.jpg' },
      { title:'Shoe',source:'/products/shoe',image:'https://cdn.example.com/logo.png' },
      { title:'Other brand',source:'https://wrong-brand.com/products/shoe',image:'https://cdn.example.com/shoe.jpg' },
    ]}}},source,'hoka.com');
    expect(result).toBeNull();
  });
  it('accepts product cards linked to the official site and resolves relative images', () => {
    expect(parseBrandShowcase({url:source,metadata:{title:'HOKA'},parsed:{data:{products:[{title:'Clifton',source:'/products/clifton',image:'/images/clifton.webp'}]}}},source,'hoka.com')?.products)
      .toEqual([{title:'Clifton',source:'https://hoka.com/products/clifton',image:'https://hoka.com/images/clifton.webp'}]);
  });
  it('uses a product page image only when the official page also identifies the product heading',()=>{
    expect(parseBrandShowcase({url:source,metadata:{title:'Clifton',image:'https://cdn.example.com/clifton.jpg'},parsed:{data:{heading:'Clifton 10'}}},source,'hoka.com')?.products)
      .toEqual([{title:'Clifton 10',source,image:'https://cdn.example.com/clifton.jpg'}]);
    expect(parseBrandShowcase({url:'https://hoka.com/',metadata:{title:'HOKA',image:'https://cdn.example.com/athlete.jpg'},parsed:{data:{heading:'Shop now'}}},'https://hoka.com/','hoka.com')).toBeNull();
  });
  it('excludes gift cards, machine image labels, alternate sizes and localized copies', () => {
    const result=parseBrandShowcase({url:'https://nike.com/',metadata:{jsonLd:[
      {'@type':'Product',name:'Gift Card Design 2',url:'/products/gift-card',image:'https://cdn.example.com/gift.jpg'},
      {'@type':'Product',name:'1203B218_400_SL_LT',url:'/products/shoe-code',image:'https://cdn.example.com/code.jpg'},
      {'@type':'Product',name:'Pegasus 42',url:'/us/t/pegasus-42/ABC-1',image:'https://cdn.example.com/pegasus.jpg'},
      {'@type':'Product',name:'Pegasus 42 Size 8',url:'/au/t/pegasus-42/ABC-2',image:'https://cdn.example.com/pegasus-alt.jpg'},
      {'@type':'Product',name:'Vomero 18',url:'/us/t/vomero-18/XYZ-1',image:'https://cdn.example.com/vomero.jpg'},
    ]}},'https://nike.com/','nike.com');
    expect(result?.products.map(product=>product.title)).toEqual(['Pegasus 42','Vomero 18']);
  });
});
