from pathlib import Path
src=dst=Path('../app/node_modules/@openuidev/react-ui/dist/index.mjs')
s=src.read_text(encoding='utf8')
if 'const wnd=useTurnWindow(' in s:
    start=s.index('// Quartz Web: window complete')
    end=s.index('const Messages = ({ className, loader, assistantMessage',start)
    s=s[:start]+s[end:]
hook=Path("turn-window.js").read_text(encoding="utf-8-sig")
i=s.index('const Messages = ({ className, loader, assistantMessage')
s=s[:i]+hook+'\n'+s[i:]
s=s.replace('const groups = useMemo(() => groupIntoTurns(messages), [messages]);','const groups = useMemo(() => webTurns(messages), [messages]);')
if "const wnd=useTurnWindow(" not in s:s=s.replace('useUserMessageSendAnimation(messagesRef, messages, isRunning);','const wnd=useTurnWindow(messagesRef,groups,isRunning);\n useUserMessageSendAnimation(messagesRef, messages, isRunning);')
s=s.replace('groups.map((group) => /* @__PURE__ */ jsx(RenderGroup, {','''wnd.top>0 && jsx("div",{"aria-hidden":true,"data-qpad":"top",style:{height:wnd.top,flexShrink:0}}),
            groups.slice(wnd.start,wnd.end).map((group,i) => jsx("div",{"data-qrow":wnd.start+i,"data-qtotal":groups.length,style:{display:"flow-root",flexShrink:0,width:"100%"},children:jsx(RenderGroup, {''')
if '"data-qpad":"bottom"' not in s:s=s.replace('}, group.messages[0].id)),','''})}, group.messages[0].id)),
           wnd.bottom>0 && jsx("div",{"aria-hidden":true,"data-qpad":"bottom",style:{height:wnd.bottom,flexShrink:0}}),''')
if 'jsx(TurnRail,' not in s:
    start=s.index('\tuseScrollToBottom({',s.index('const ScrollArea = ({ children, className, scrollVariant'))
    end=s.index('\treturn /* @__PURE__ */ jsxs("div"',start)
    s=s[:start]+s[end:]
    pos=s.index('jsx(ScrollToLatest, { scrollRef: ref })',start)
    s=s[:pos]+'jsx(TurnRail, { scrollRef: ref, messages }), '+s[pos:]
s=s.replace('jsx(ScrollToLatest, { scrollRef: ref })','jsx(TurnEdges, { scrollRef: ref })')
# Keep the optional reading space outside the actual loading indicator.
if '"data-qspace"' not in s:
    before='isRunning && /* @__PURE__ */ jsx("div", { children: loader }),'
    assert before in s
    s=s.replace(before,before+'\n\t\t\tisRunning && jsx("div", {"aria-hidden":true,"data-qspace":"",style:{height:"max(0px, calc(100dvh - 200px))",flexShrink:0}}),',1)
assert s.count('"data-qrow":wnd.start+i')==1 and 'const wnd=' in s
dst.write_text(s,encoding="utf8")
