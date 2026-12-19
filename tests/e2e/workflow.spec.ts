import {test,expect} from '@playwright/test'
test('sandbox listing, purchase and transfer',async({playwright})=>{
 test.skip(test.info().project.name!=='desktop','API workflow runs once')
 const seller=await playwright.request.newContext({baseURL:'http://localhost:3000'})
 const buyer=await playwright.request.newContext({baseURL:'http://localhost:3000'})
 await seller.post('/api/v1/auth/login',{data:{account:'seller'}})
 await buyer.post('/api/v1/auth/login',{data:{account:'buyer'}})
 const dash=await (await seller.get('/api/v1/dashboard')).json()
 const k=dash.inventory[0]
 test.skip(!k,'No remaining sandbox seller inventory')
 const payload={typeId:k.type_id,reference:k.reference,price:k.price+k.fees}
 expect((await seller.post('/api/v1/listings',{data:{...payload,price:payload.price+1}})).status()).toBe(400)
 const listing=await (await seller.post('/api/v1/listings',{data:payload})).json()
 const key=crypto.randomUUID()
 const order=await (await buyer.post('/api/v1/checkout',{data:{listingId:listing.id,key}})).json()
 expect(order.id).toBeTruthy()
 expect((await (await buyer.post('/api/v1/checkout',{data:{listingId:listing.id,key}})).json()).id).toBe(order.id)
 expect((await buyer.post('/api/v1/orders/'+order.id+'/action',{data:{action:'confirm'}})).status()).toBe(403)
 expect((await seller.post('/api/v1/orders/'+order.id+'/action',{data:{action:'transfer'}})).ok()).toBeTruthy()
 expect((await buyer.post('/api/v1/orders/'+order.id+'/action',{data:{action:'confirm'}})).ok()).toBeTruthy()
 await seller.dispose();await buyer.dispose()
})
