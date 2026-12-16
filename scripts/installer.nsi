Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"

Name "Elysium"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Elysium"
SetCompressor /SOLID lzma
AllowSkipFiles off
ManifestDPIAware true
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Elysium"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Elysium Browser Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Elysium contributors"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ElysiumBrowser"
!define MUI_ICON "${WORK}\elysium.ico"
!define MUI_UNICON "${WORK}\elysium.ico"
!define MUI_WELCOMEPAGE_TITLE "Install Elysium ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Setup will install this preview for your Windows account and add Elysium to the Start menu.$\r$\n$\r$\nClose Elysium before continuing. Your browser profile will be preserved.$\r$\n$\r$\nThis preview is unsigned. Updates are manual. Use test accounts and disposable passwords."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Elysium is installed"
!define MUI_FINISHPAGE_TEXT "Open Elysium from the Start menu when you are ready."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Integrate

!macro Initialize Prefix
Function ${Prefix}.onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "Elysium requires 64-bit Windows." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
  StrCpy $Integrate 1
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/NOINTEGRATION" $R1
  ${IfNot} ${Errors}
    StrCpy $Integrate 0
  ${EndIf}
  ClearErrors
FunctionEnd
!macroend

!insertmacro Initialize ""
!insertmacro Initialize "un."

!macro RequireClosed
  ${If} ${FileExists} "$INSTDIR\Elysium.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\Elysium.exe" a
    ${If} ${Errors}
      MessageBox MB_ICONSTOP|MB_OK "Close Elysium and try again." /SD IDOK
      SetErrorLevel 1
      Abort
    ${EndIf}
    FileClose $0
  ${EndIf}
!macroend

Section "Elysium"
  !insertmacro RequireClosed
  !include "${WORK}\install.nsh"
  SetOutPath "$INSTDIR"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} $Integrate == 1
    CreateShortcut "$SMPROGRAMS\Elysium.lnk" "$INSTDIR\Elysium.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Elysium"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Elysium"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\Elysium.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
    SectionGetSize 0 $0
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" $0
  ${EndIf}
  ${If} ${Errors}
    MessageBox MB_ICONSTOP|MB_OK "Windows could not finish installing Elysium." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
SectionEnd

Section "Uninstall"
  !insertmacro RequireClosed
  SetOutPath "$TEMP"
  !include "${WORK}\remove.nsh"
  ${If} $Integrate == 1
    ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      Delete "$SMPROGRAMS\Elysium.lnk"
      DeleteRegKey HKCU "${UNINSTALL_KEY}"
    ${EndIf}
  ${EndIf}
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
