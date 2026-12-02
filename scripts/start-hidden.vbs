' Lance le serveur sans fenetre. Arguments optionnels : chemin complet de node.exe, puis du point d'entree.
Option Explicit
Dim fso, sh, root, node, entry
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
node = "node"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
entry = root & "\dist\server\server\index.js"
If WScript.Arguments.Count > 1 Then entry = WScript.Arguments(1)
sh.CurrentDirectory = root
sh.Run """" & node & """ """ & entry & """", 0, False
