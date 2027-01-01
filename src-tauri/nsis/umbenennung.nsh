; Namenswechsel „Lifeline Hub“ → „Lageline“ (LLH-2804).
;
; Die Vorlage von Tauri leitet Ordner, Verknüpfungen und Uninstall-Eintrag vom Produktnamen ab.
; Ohne diese Hooks stünde Lageline nach einem Update neben der alten Installation, und im
; Update-Modus (/UPDATE) legt die Vorlage auch keine Verknüpfungen an.
;
; Den alten Deinstaller rufen die Hooks nicht auf: er löst angeheftete Symbole aus der Taskleiste.
; Die Daten liegen unter der Bundle-ID in %APPDATA% und %LOCALAPPDATA%; hier fasst sie nichts an.
;
; Nur Makros, keine Funktionen: Die Vorlage definiert MANUKEY, MAINBINARYNAME usw. erst nach
; dieser Datei.

!define ALTER_NAME "Lifeline Hub"

Var AlterOrdner
Var AltesProgramm
Var AlteSuche
Var AlteVerknuepfung
Var NeueVerknuepfung
Var Versuche

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $AlterOrdner SHCTX "${MANUKEY}\${ALTER_NAME}" ""
  StrCpy $AltesProgramm "$AlterOrdner\${MAINBINARYNAME}.exe"

  ; Die Vorlage beendet nur ein Programm im neuen Ordner. Vor dem ersten Kopieren: Wer den
  ; Dialog abbricht, behält die alte Installation.
  ${If} $AlterOrdner != ""
  ${AndIf} $AlterOrdner != $INSTDIR
  ${AndIf} ${FileExists} "$AltesProgramm"
    !insertmacro CheckIfAppIsRunning "$AltesProgramm" "${ALTER_NAME}"
  ${EndIf}
!macroend

; Läuft erst, wenn Lageline vollständig installiert ist.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $AlterOrdner != ""
    !insertmacro VerknuepfungenUmziehen "$SMPROGRAMS"
    !insertmacro VerknuepfungenUmziehen "$DESKTOP"
    !insertmacro VerknuepfungenUmziehen "$SMSTARTUP"
    !insertmacro VerknuepfungenUmziehen "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"

    ${If} $AlterOrdner != $INSTDIR
      ; Ein eben beendetes Programm gibt seine Datei mit Verzug frei.
      StrCpy $Versuche 0
      ${Do}
        Delete "$AltesProgramm"
        ${IfThen} $Versuche >= 20 ${|} ${ExitDo} ${|}
        ${IfNotThen} ${FileExists} "$AltesProgramm" ${|} ${ExitDo} ${|}
        IntOp $Versuche $Versuche + 1
        Sleep 250
      ${Loop}
      ${IfNot} ${FileExists} "$AltesProgramm"
        Delete "$AlterOrdner\uninstall.exe"
        ; Ohne /r: was sonst noch im Ordner liegt, gehört nicht der App.
        RMDir "$AlterOrdner"
      ${EndIf}
    ${EndIf}

    ; Ließ sich das alte Programm nicht löschen, bleibt sein Eintrag unter „Installierte Apps“,
    ; damit es sich von Hand entfernen lässt.
    ${If} $AlterOrdner == $INSTDIR
    ${OrIfNot} ${FileExists} "$AltesProgramm"
      DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ALTER_NAME}"
      DeleteRegKey SHCTX "${MANUKEY}\${ALTER_NAME}"
    ${EndIf}
  ${EndIf}
!macroend

; Stellt jede Verknüpfung in `ordner`, die auf das alte Programm zeigt, auf Lageline um. Die vom
; alten Installer angelegte heißt danach „Lageline“, eine selbst benannte behält ihren Namen. In
; der Taskleiste behält auch die vom System angelegte ihren Namen: Windows merkt sich die Datei.
!macro VerknuepfungenUmziehen ordner
  FindFirst $AlteSuche $AlteVerknuepfung "${ordner}\*.lnk"
  ${DoWhile} $AlteVerknuepfung != ""
    !insertmacro IsShortcutTarget "${ordner}\$AlteVerknuepfung" "$AltesProgramm"
    Pop $0
    ${If} $0 = 1
      StrCpy $NeueVerknuepfung $AlteVerknuepfung
      !if "${ordner}" != "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
        ${If} $AlteVerknuepfung == "${ALTER_NAME}.lnk"
          StrCpy $NeueVerknuepfung "${PRODUCTNAME}.lnk"
          Delete "${ordner}\$AlteVerknuepfung"
        ${EndIf}
      !endif
      CreateShortcut "${ordner}\$NeueVerknuepfung" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "${ordner}\$NeueVerknuepfung"
    ${EndIf}
    FindNext $AlteSuche $AlteVerknuepfung
  ${Loop}
  FindClose $AlteSuche
!macroend
