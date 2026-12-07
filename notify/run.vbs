' 원본: 사내 PC 도구 알림/run.vbs (공개본에 맞게 줄임)
' 작업 서버 새 판 알림. 창 없이 watch.mjs 를 돌림. 윈도 작업 스케줄러에 10분마다 이 파일을 부르게 등록
' NOTIFY_SOURCE 는 사용자 환경 변수로 미리 정해 둠 (setx NOTIFY_SOURCE ...)
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "node """ & dir & "\watch.mjs""", 0, True
