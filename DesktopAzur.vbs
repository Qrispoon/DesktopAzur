Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir
electronExe = appDir & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(electronExe) Then
  WshShell.Run """" & electronExe & """ .", 0, False
Else
  MsgBox "electron.exe not found in node_modules\electron\dist.", 48, "DesktopAzur"
End If
