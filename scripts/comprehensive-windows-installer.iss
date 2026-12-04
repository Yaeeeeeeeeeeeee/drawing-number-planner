; Chinese installer for the pinned P4 candidate; user data stays outside the install directory.
#ifndef PackageRoot
  #error PackageRoot must point to the verified package
#endif
#ifndef InstallerOutput
  #error InstallerOutput must be explicit
#endif

#ifndef ApplicationVersion
  #error ApplicationVersion must be read from the packaged application
#endif

[Setup]
AppId={{69BB0C19-7394-4ADC-92D1-54A7D56B32EF}
AppName=图号规划器
AppVersion={#ApplicationVersion}
AppPublisher=Drawing Number Planner
DefaultDirName={localappdata}\Programs\DrawingNumberPlanner
UsePreviousAppDir=no
DefaultGroupName=图号规划器
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
DisableDirPage=no
DirExistsWarning=yes
ShowLanguageDialog=no
OutputDir={#InstallerOutput}
OutputBaseFilename=图号规划器-Windows-x64-安装包
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\图号规划器.exe

[Languages]
Name: "chinesesimplified"; MessagesFile: "installer-languages\ChineseSimplified.isl"

[Files]
Source: "{#PackageRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\图号规划器"; Filename: "{app}\图号规划器.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\图号规划器"; Filename: "{app}\图号规划器.exe"; WorkingDir: "{app}"

[UninstallDelete]
Type: files; Name: "{app}\installation.id"

[Code]
function NormalizeInstallDirectory(const Directory: String): String;
begin
  Result := Directory;
  if (Directory <> '') and
     (CompareText(RemoveBackslashUnlessRoot(ExpandFileName(Directory)),
       RemoveBackslashUnlessRoot(ExpandConstant('{userdesktop}'))) = 0) then
    Result := AddBackslash(ExpandConstant('{userdesktop}')) + 'DrawingNumberPlanner';
end;

procedure BrowseInstallDirectory(Sender: TObject);
var
  Directory: String;
begin
  Directory := WizardDirValue;
  { The shell picker exposes Desktop and redirected known folders. Preserve
    selected subfolders exactly; keep application files out of Desktop itself. }
  Log('Opening Windows Shell installation-folder picker');
  if BrowseForFolder('选择安装文件夹（可以选择桌面上的文件夹）', Directory, True) then
  begin
    WizardForm.DirEdit.Text := NormalizeInstallDirectory(Directory);
    Log('Selected installation folder: ' + WizardDirValue);
  end
  else
    Log('Windows Shell installation-folder picker cancelled');
end;

procedure InitializeWizard();
begin
  { Also normalize /DIR before silent Setup processes the directory page. }
  WizardForm.DirEdit.Text := NormalizeInstallDirectory(WizardDirValue);
  WizardForm.DirBrowseButton.OnClick := @BrowseInstallDirectory;
end;

function HasOldAcceptanceSeed(const Directory: String): Boolean;
begin
  Result := DirExists(AddBackslash(Directory) + 'resources\app\acceptance-seed');
end;

function ExistingSampleMessage(): String;
begin
  Result := '所选目录中存在旧版示例资料。为确保本版以无业务数据状态安装，请选择新的安装目录。旧目录、示例资料和个人数据不会被删除。';
end;

function InitializeSetup(): Boolean;
var
  RequestedDirectory: String;
begin
  { Refuse an explicitly supplied old target before a silent wizard is created. }
  RequestedDirectory := ExpandConstant('{param:DIR|}');
  RequestedDirectory := NormalizeInstallDirectory(RequestedDirectory);
  Result := not ((RequestedDirectory <> '') and HasOldAcceptanceSeed(RequestedDirectory));
  if not Result then
    Log(ExistingSampleMessage());
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpSelectDir then
    WizardForm.DirEdit.Text := NormalizeInstallDirectory(WizardDirValue);
  if (CurPageID = wpSelectDir) and HasOldAcceptanceSeed(WizardDirValue) then
  begin
    MsgBox(ExistingSampleMessage(), mbError, MB_OK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  { Runs in interactive and silent /DIR installs, before any package file is copied. }
  if HasOldAcceptanceSeed(ExpandConstant('{app}')) then
    Result := ExistingSampleMessage()
  else
    Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  InstallationId: String;
begin
  if CurStep = ssPostInstall then
  begin
    { A successful installation gets its own identity, even for the same version.
      This marker is application metadata; no business directory is touched. }
    InstallationId := GetDateTimeString('yyyymmddhhnnsszzz', '-', ':');
    if not SaveStringToFile(ExpandConstant('{app}\installation.id'), InstallationId, False) then
      RaiseException('无法保存本次安装标识，请检查安装目录权限。');
  end;
end;

{ Recognize only timestamped files produced by older app versions. }
function LegacyBackupName(Name: String): Boolean;
var
  Prefix, Stamp, Suffix: String;
  I, N: Integer;
begin
  Result := False;
  if CompareText(ExtractFileExt(Name), '.db') <> 0 then Exit;
  Name := ChangeFileExt(Name, '');
  N := Pos('-', Name);
  if N = 0 then Exit;
  Prefix := Copy(Name, 1, N - 1);
  if (Prefix <> 'daily') and (Prefix <> 'migration') and
     (Prefix <> 'restore') and (Prefix <> 'import') then Exit;
  Stamp := Copy(Name, N + 1, Length(Name));
  if Length(Stamp) < 19 then Exit;
  for I := 1 to 19 do begin
    if (I = 9) or (I = 16) then begin
      if Stamp[I] <> '-' then Exit;
    end else if (Stamp[I] < '0') or (Stamp[I] > '9') then Exit;
  end;
  if Length(Stamp) > 19 then begin
    if Stamp[20] <> '-' then Exit;
    Suffix := Copy(Stamp, 21, Length(Stamp));
    if Length(Suffix) = 0 then Exit;
    for I := 1 to Length(Suffix) do
      if (Suffix[I] < '0') or (Suffix[I] > '9') then Exit;
  end;
  Result := True;
end;

function GetFileAttributesW(Path: String): LongWord;
  external 'GetFileAttributesW@kernel32.dll stdcall';

function PlainDirectory(Path: String): Boolean;
var Attr: LongWord;
begin
  Attr := GetFileAttributesW(Path);
  Result := (Attr <> $FFFFFFFF) and ((Attr and $10) <> 0) and ((Attr and $400) = 0);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Root, DataDir, BackupDir, FilePath: String;
  Folder, Item: TFindRec;
  Approved: Boolean;
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent then Exit;
  Root := ExpandConstant('{userappdata}\DrawingNumberPlanner');
  if not PlainDirectory(Root) then Exit;
  Approved := False;
  if FindFirst(Root + '\data*', Folder) then try
    repeat
      DataDir := Root + '\' + Folder.Name;
      BackupDir := DataDir + '\backups';
      if ((Folder.Name = 'data') or (Copy(Folder.Name, 1, 5) = 'data-')) and
         PlainDirectory(DataDir) and PlainDirectory(BackupDir) then
        if FindFirst(BackupDir + '\*.db', Item) then try
          repeat
            if ((Item.Attributes and $410) = 0) and LegacyBackupName(Item.Name) then begin
              if not Approved then begin
                Approved := MsgBox('清理本机默认数据目录中的旧版自动数据库备份？主数据库和手动备份将保留。', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
                if not Approved then Exit;
              end;
              FilePath := BackupDir + '\' + Item.Name;
              if DeleteFile(FilePath) and (Copy(Item.Name, 1, 6) = 'daily-') then
                DeleteFile(FilePath + '.planning-drafts.json');
            end;
          until not FindNext(Item);
        finally FindClose(Item); end;
      if Approved then if PlainDirectory(DataDir) and PlainDirectory(BackupDir) then RemoveDir(BackupDir);
    until not FindNext(Folder);
  finally FindClose(Folder); end;
end;
