using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;
using WinRT.Interop;

internal static class Program {
 [STAThread] static void Main(string[] args) {
  try {
   if(args.Length<2 || !new[]{"file","link","check"}.Contains(args[0])) throw new ArgumentException("Choose a file or link to share.");
   ApplicationConfiguration.Initialize();
   Application.Run(new ShareForm(args[0],args[1],args.Length>2?args[2]:"Kizuna video"));
  } catch(Exception e) { Console.Error.WriteLine(e.Message); Environment.ExitCode=1; }
 }
}
internal sealed class ShareForm:Form {
 private DataTransferManager? manager;
 private readonly string mode,value,title;
 internal ShareForm(string mode,string value,string title){this.mode=mode;this.value=value;this.title=title;Text="Share from Kizuna";Width=420;Height=160;StartPosition=FormStartPosition.CenterScreen;
  var close=new Button{Text="Close",Dock=DockStyle.Bottom,Height=40};close.Click+=(_,_)=>Close();Controls.Add(close);
  Controls.Add(new Label{Text="Choose an application in the Windows sharing panel.",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter});
  Shown+=async(_,_)=>await Share();
 }
 private async Task Share(){try{
  StorageFile? file=null;Uri? link=null;
  if(mode!="link")file=await StorageFile.GetFileFromPathAsync(Path.GetFullPath(value));
  else {link=new Uri(value);if(link.Scheme!="http"&&link.Scheme!="https")throw new ArgumentException("Unsupported link.");}
  if(mode=="check"){Console.WriteLine("FILE_OK "+file!.Name);Close();return;}
  manager=DataTransferManagerInterop.GetForWindow(Handle);
  manager.DataRequested+=(_,args)=>{args.Request.Data.Properties.Title=title;args.Request.Data.RequestedOperation=DataPackageOperation.Copy;if(file!=null)args.Request.Data.SetStorageItems(new IStorageItem[]{file});else args.Request.Data.SetWebLink(link!);};
  DataTransferManagerInterop.ShowShareUIForWindow(Handle);Console.WriteLine("SHARE_UI_OPENED");
 }catch(Exception e){Console.Error.WriteLine(e.Message);Environment.ExitCode=1;Close();}}
}
