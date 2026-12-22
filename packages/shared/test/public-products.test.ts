import { describe,expect,it,vi } from 'vitest';
import { parsePublicProducts } from '../../../apps/web/src/lib/server/public-products.ts';
vi.mock('server-only',()=>({}));
describe('Verified public product catalogs',()=>{
  it('uses published product names, photos and official product links',()=>{
    expect(parsePublicProducts({products:[{title:'Runner',handle:'runner',images:[{src:'https://cdn.example.com/runner.jpg'}],product_type:'Running shoes'}]},'hoka.com'))
      .toMatchObject({products:[{title:'Runner',source:'https://hoka.com/products/runner',image:'https://cdn.example.com/runner.jpg'}]});
  });
  it('excludes gift cards and non-product response bodies',()=>{
    expect(parsePublicProducts({products:[{title:'Gift Card',handle:'gift-card',images:[{src:'https://cdn.example.com/card.jpg'}]}]},'hoka.com')).toBeNull();
    expect(parsePublicProducts({ads:[{image:'https://cdn.example.com/ad.jpg'}]},'hoka.com')).toBeNull();
  });
});
