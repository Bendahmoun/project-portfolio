import Foundation

struct SiteRule: Codable, Identifiable { var id: String { host }; var host: String; var monitor=false; var auto=false }
struct Detection: Codable, Identifiable { var id: String; var pageURL: String; var mediaURL: String; var title: String; var kind: String; var observedAt: Date }
struct SharedState: Codable { var sites: [SiteRule]=[]; var detections: [Detection]=[]; var quality=1080 }
enum KizunaError: LocalizedError { case message(String); var errorDescription: String? { if case let .message(text)=self { return text }; return nil } }
func publicURL(_ text: String) throws -> URL {
 guard text.utf8.count<=8192,let url=URL(string:text),url.scheme=="https",url.host != nil,url.user==nil,url.password==nil else { throw KizunaError.message("Use a complete public HTTPS video link.") };return url
}
final class SharedStore {
 private func file() throws -> URL { guard let group=Bundle.main.object(forInfoDictionaryKey:"KizunaAppGroup") as? String,let root=FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:group) else { throw KizunaError.message("Enable the same App Group on both Xcode targets.") };return root.appendingPathComponent("video-state.json") }
 func read() throws -> SharedState { let url=try file();var result=SharedState(),failure:Error?,coordination:NSError?;NSFileCoordinator().coordinate(readingItemAt:url,options:[],error:&coordination){location in do { if FileManager.default.fileExists(atPath:location.path){result=try JSONDecoder().decode(SharedState.self,from:Data(contentsOf:location))} }catch{failure=error}};if let failure {throw failure};if let coordination,FileManager.default.fileExists(atPath:url.path){throw coordination};return result }
 @discardableResult func update(_ change:(inout SharedState)throws->Void) throws -> SharedState { let url=try file();var state=SharedState(),failure:Error?,coordination:NSError?;NSFileCoordinator().coordinate(writingItemAt:url,options:.forMerging,error:&coordination){location in do {if FileManager.default.fileExists(atPath:location.path){state=try JSONDecoder().decode(SharedState.self,from:Data(contentsOf:location))};try change(&state);try JSONEncoder().encode(state).write(to:location,options:.atomic)}catch{failure=error}};if let failure{throw failure};if let coordination{throw coordination};return state }
}
