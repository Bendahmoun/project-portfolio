import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
 func beginRequest(with context:NSExtensionContext){var response:[String:Any];do{
  guard let input=context.inputItems.first as? NSExtensionItem,let message=input.userInfo?[SFExtensionMessageKey] as? [String:Any],let type=message["type"] as? String else{throw KizunaError.message("Invalid extension request.")}
  let store=SharedStore();let state=try store.read()
  if type=="status" {response=["ok":true,"count":state.detections.count]}
  else {let page=try publicURL(message["pageUrl"] as? String ?? "");let allowed=state.sites.contains{$0.host==page.host?.lowercased() && $0.monitor}
   if type=="policy"{response=["ok":true,"monitor":allowed]}
   else if type=="detect" {guard allowed,let items=message["items"] as? [[String:Any]],items.count<=20 else{throw KizunaError.message("This website is not monitored.")};try store.update{state in
    guard state.sites.contains(where:{$0.host==page.host?.lowercased() && $0.monitor})else{return}
    for item in items {let media=try publicURL(item["mediaUrl"] as? String ?? "");let kind=item["kind"] as? String ?? "";guard ["Video","HLS stream","DASH stream"].contains(kind),!state.detections.contains(where:{$0.mediaURL==media.absoluteString && $0.pageURL==page.absoluteString}) else{continue};state.detections.append(Detection(id:UUID().uuidString,pageURL:page.absoluteString,mediaURL:media.absoluteString,title:String((item["title"] as? String ?? "Safari video").prefix(300)),kind:kind,observedAt:Date()))};state.detections=Array(state.detections.suffix(160))};response=["ok":true]
   }else{throw KizunaError.message("Unsupported request.")}
  }
 }catch{response=["ok":false,"message":error.localizedDescription]};let item=NSExtensionItem();item.userInfo=[SFExtensionMessageKey:response];context.completeRequest(returningItems:[item])}
}
