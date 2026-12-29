package app.inviteall.mobile;

import android.app.Activity;
import com.android.billingclient.api.*;
import java.util.*;
import org.json.*;

/** Google Play purchases. Play keeps the record, so this needs no server of ours. */
class Billing implements PurchasesUpdatedListener {
    interface Listener { void send(String action, Object value); }
    static final String PASS="app.inviteall.mobile.pass", LIFETIME="app.inviteall.mobile.lifetime";
    private final Activity activity;
    private final Listener listener;
    private final BillingClient client;
    private final Map<String,ProductDetails> products=new LinkedHashMap<>();
    private List<Purchase> owned=new ArrayList<>();
    private boolean connecting,checked;

    Billing(Activity activity,Listener listener){
        this.activity=activity;
        this.listener=listener;
        client=BillingClient.newBuilder(activity).setListener(this)
          .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
          .enableAutoServiceReconnection().build();
    }
    void close(){client.endConnection();}

    void refresh(){
        if(client.isReady()){loadProducts();loadPurchases();return;}
        if(connecting)return;
        connecting=true;
        client.startConnection(new BillingClientStateListener(){
            @Override public void onBillingSetupFinished(BillingResult r){
                activity.runOnUiThread(()->{
                    connecting=false;
                    if(ok(r)){loadProducts();loadPurchases();}
                });
            }
            @Override public void onBillingServiceDisconnected(){activity.runOnUiThread(()->connecting=false);}
        });
    }
    private static boolean ok(BillingResult r){return r.getResponseCode()==BillingClient.BillingResponseCode.OK;}

    private void loadProducts(){
        List<QueryProductDetailsParams.Product> ids=new ArrayList<>();
        for(String id:new String[]{PASS,LIFETIME})
            ids.add(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(ids).build(),(r,result)->activity.runOnUiThread(()->{
            if(!ok(r))return;
            products.clear();
            for(ProductDetails p:result.getProductDetailsList())products.put(p.getProductId(),p);
            report();
        }));
    }
    private void loadPurchases(){
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),(r,list)->activity.runOnUiThread(()->{
            // Keep the last known purchases if Play cannot answer.
            if(!ok(r))return;
            checked=true;
            owned=new ArrayList<>(list);
            for(Purchase p:owned)acknowledge(p);
            report();
        }));
    }
    // Play refunds a purchase that is not acknowledged within three days.
    private void acknowledge(Purchase p){
        if(p.getPurchaseState()==Purchase.PurchaseState.PURCHASED&&!p.isAcknowledged())
            client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),r->{});
    }
    // Prices can arrive first. Reporting then would briefly take away a paid plan.
    private void report(){
        if(!checked)return;
        try{
            JSONArray offers=new JSONArray(),bought=new JSONArray();
            for(ProductDetails p:products.values()){
                ProductDetails.OneTimePurchaseOfferDetails offer=p.getOneTimePurchaseOfferDetails();
                if(offer!=null)offers.put(new JSONObject().put("id",p.getProductId()).put("price",offer.getFormattedPrice()));
            }
            for(Purchase p:owned)
                if(p.getPurchaseState()==Purchase.PurchaseState.PURCHASED)
                    for(String id:p.getProducts())bought.put(new JSONObject().put("id",id).put("time",p.getPurchaseTime()));
            listener.send("store",new JSONObject().put("offers",offers).put("owned",bought));
        }catch(JSONException ignored){}
    }

    /** @param again true when the interface knows the last pass has run out. */
    void buy(String id,boolean again){
        ProductDetails product=products.get(id);
        if(product==null){listener.send("purchase","failed");return;}
        if(again&&PASS.equals(id))
            for(Purchase p:owned)
                if(p.getProducts().contains(PASS)&&p.getPurchaseState()==Purchase.PurchaseState.PURCHASED){
                    // Play sells a pass again only after the old one is used up. This happens only
                    // when buying, so a wrong phone clock can never throw away a paid pass.
                    client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),(r,token)->activity.runOnUiThread(()->{
                        if(ok(r)){owned.remove(p);launch(product);}else listener.send("purchase","failed");
                    }));
                    return;
                }
        launch(product);
    }
    private void launch(ProductDetails product){
        BillingFlowParams.ProductDetailsParams.Builder item=BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product);
        ProductDetails.OneTimePurchaseOfferDetails offer=product.getOneTimePurchaseOfferDetails();
        if(offer!=null&&offer.getOfferToken()!=null)item.setOfferToken(offer.getOfferToken());
        BillingResult r=client.launchBillingFlow(activity,BillingFlowParams.newBuilder().setProductDetailsParamsList(List.of(item.build())).build());
        if(!ok(r))listener.send("purchase","failed");
    }
    @Override public void onPurchasesUpdated(BillingResult r,List<Purchase> list){
        activity.runOnUiThread(()->{
            int code=r.getResponseCode();
            boolean pending=false;
            if(list!=null)for(Purchase p:list)pending|=p.getPurchaseState()==Purchase.PurchaseState.PENDING;
            listener.send("purchase",
              code==BillingClient.BillingResponseCode.USER_CANCELED?"cancelled":
              ok(r)?(pending?"pending":"done"):
              code==BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED?"done":"failed");
            loadPurchases();
        });
    }
}
