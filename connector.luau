local a={cache={}::any}do do local function __modImpl()local b={}

function b.GetEnvironment(c)
if type(c.getgenv)=="function"then
local d,e=pcall(c.getgenv)
if d and type(e)=="table"then return e,"getgenv"end
end
if type(c._G)=="table"then return c._G,"_G"end
return c,"script"
end

function b.new(c)
c=c or getfenv(0)
local d,e=b.GetEnvironment(c)
local function lookup(f)
local g=d[f]
if g==nil then g=c[f]end
return g
end
local function nested(f,g)
local h=lookup(f)
return type(h)=="table"and h[g]or nil
end
local function firstFunction(...)
for f=1,select("#",...)do
local g=select(f,...)
if type(g)=="function"then return g end
end
return nil
end

local f=firstFunction(lookup"request",lookup"http_request",nested("syn","request"),nested("http","request"))
local g=firstFunction(lookup"setthreadidentity",lookup"setidentity",nested("syn","set_thread_identity"))
local h=firstFunction(lookup"cloneref")
local i=firstFunction(lookup"getnilinstances")
local j=firstFunction(nested("WebSocket","connect"),nested("websocket","connect"))
local k={
name="Unknown",version="",environment=e,
available={
getgenv=e=="getgenv",request=f~=nil,websocket=j~=nil,
setthreadidentity=g~=nil,cloneref=h~=nil,
getnilinstances=i~=nil,
},
}
for l,m in{"loadstring","decompile","getscriptbytecode","getconnections","firesignal","hookmetamethod","hookfunction","getnamecallmethod","newcclosure","checkcaller"}do
k.available[m]=type(lookup(m))=="function"
end
local l=firstFunction(lookup"identifyexecutor",lookup"getexecutorname")
if l then
local m,n,o=pcall(l)
if m then
k.name=tostring(n or"Unknown")
k.version=tostring(o or"")
end
end

local m={Environment=d,Info=k,ConnectWebSocket=j,Lookup=lookup}

function m.Request(n)
assert(f,"This executor needs request, http_request, syn.request or http.request to connect to MCP.")
local o=f(n)
assert(type(o)=="table","Executor HTTP request returned no response table.")
return{
StatusCode=tonumber(o.StatusCode or o.Status or o.status_code or o.status),
Body=o.Body or o.body,
Headers=o.Headers or o.headers or{},
}
end


function m.HttpGet(n)
local o,p=pcall(function()
return game:HttpGet(n)
end)
if o and type(p)=="string"then
return p
end
local q=m.Request{Url=n,Method="GET"}
assert(q.StatusCode==200 and type(q.Body)=="string",
"HTTP GET "..n.." failed with status "..tostring(q.StatusCode))
return q.Body
end

function m.SetThreadIdentity(n)
if not g then return false end
local o=pcall(g,n or 8)

k.available.setthreadidentity=o

return o
end

function m.CloneReference(n)
if h then
local o,p=pcall(h,n)
if o and p~=nil then
k.available.cloneref=true
return p
end
k.available.cloneref=false
end
return n
end

function m.GetNilInstances()
if i then
local n,o=pcall(i)
if n and type(o)=="table"then
k.available.getnilinstances=true
return o
end
k.available.getnilinstances=false
end
return{}
end

function m.RequireRemoteSpySupport()
local n={}
for o,p in{"hookmetamethod","hookfunction","getnamecallmethod","newcclosure","checkcaller"}do
if not k.available[p]then table.insert(n,p)end
end
assert(#n==0,"Remote spying is unavailable on this executor: missing "..table.concat(n,", ")..". Execution, inspection and decompilation remain available.")
end

return m
end

return b end function a.a():typeof(__modImpl())local b=a.cache.a if not b then b={c=__modImpl()}a.cache.a=b end return b.c end end do local function __modImpl()








local b,c,d,e,f,g,h,i,j=
table,string,next,pcall,game,workspace,tostring,tonumber,getmetatable

local k=c.format
local l=c.char
local m=c.gsub
local n=c.match
local o=c.rep
local p=c.sub
local q=c.gmatch

local r=b.concat

local s=typeof or type

local function LookupTable(t)
local u={}
for v,w in d,t do
u[w]=true
end

return u
end



local t=LookupTable{
"and","break","do","else",
"elseif","end","false","for",
"function","if","in","local",
"nil","not","or","repeat",
"return","then","true","until",
"while","continue"
}


local u=LookupTable{
"number","string","boolean","Enum",
"EnumItem","Enums"
}

local v="^[A-Za-z_][A-Za-z0-9_]*$"

local function CheckType(w,x,...)
local y={...}
local z=LookupTable(y)
local A=s(w)

if not z[A]then
error(k(
"LuaEncode: Incorrect type for `%s`: `%s` expected, got `%s`",
x,
r(y,", "),
A
),0)
end

return w
end



local w
do

local x={
["\""]="\\\"",
["\\"]="\\\\",
["\a"]="\\a",
["\b"]="\\b",
["\t"]="\\t",
["\n"]="\\n",
["\v"]="\\v",
["\f"]="\\f",
["\r"]="\\r",
}

for y=0,255 do
l=l
local z=l(y)

if not x[z]and(y<32 or y>126)then
x[z]=k("\\x%02X",y)
end
end

function w(y)


return r{'"',m(y,"[%z\\\"\1-\31\127-\255]",x),'"'}
end
end


local function CommentBlock(x)
local y=-1
for z in q(x,"%](=*)%]")do
if#z>y then
y=#z
end
end

local z=o("=",y+1)
return"--["..z.."["..x.."]"..z.."]"
end

local x
do
local function IsService(y)


local z,A=e(f.FindService,f,y.ClassName)
if z and A then
return true
end

return false
end



function x(y,z)
local A=y
if not A then
return
end

local B=""

while A do
local C=A.Name
local D=A.ClassName
local E=A.Parent

if E==f and IsService(A)then


B=":GetService("..w(D)..")"..B
elseif z then
B=":FindFirstChild("..w(C)..")"..B
elseif not t[C]and n(C,v)then


B="."..C..B
else
B="["..w(C).."]"..B
end

if E==f then
B="game"..B
return B
elseif E==g then
B="workspace"..B
return B
end


A=E
end

return
end
end




































local function LuaEncode(y,z)
z=z or{}

CheckType(y,"inputTable","table")
CheckType(z,"options","table")

CheckType(z.Prettify,"options.Prettify","boolean","nil")
CheckType(z.PrettyPrinting,"options.PrettyPrinting","boolean","nil")
CheckType(z.IndentCount,"options.IndentCount","number","nil")
CheckType(z.InsertCycles,"options.InsertCycles","boolean","nil")
CheckType(z.OutputWarnings,"options.OutputWarnings","boolean","nil")
CheckType(z.FunctionsReturnRaw,"options.FunctionsReturnRaw","boolean","nil")
CheckType(z.UseInstancePaths,"options.UseInstancePaths","boolean","nil")
CheckType(z.UseFindFirstChild,"options.UseFindFirstChild","boolean","nil")
CheckType(z.SerializeMathHuge,"options.SerializeMathHuge","boolean","nil")

CheckType(z._StackLevel,"options._StackLevel","number","nil")
CheckType(z._VisitedTables,"options._VisitedTables","table","nil")
CheckType(z._SharedTableLarpAsRegTable,"options._SharedTableLarpAsRegTable","boolean","nil")

local A=(z.Prettify==nil and z.PrettyPrinting==nil and false)or
(z.Prettify~=nil and z.Prettify)or(z.PrettyPrinting and z.PrettyPrinting)
local B=z.IndentCount or(A and 4)or 0
local C=(z.InsertCycles==nil and false)or z.InsertCycles
local D=(z.OutputWarnings==nil and true)or z.OutputWarnings
local E=(z.FunctionsReturnRaw==nil and false)or z.FunctionsReturnRaw
local F=(z.UseInstancePaths==nil and true)or z.UseInstancePaths
local G=(z.UseFindFirstChild==nil and true)or z.UseFindFirstChild
local H=(z.SerializeMathHuge==nil and true)or z.SerializeMathHuge

local I=z._StackLevel or 1
local J=z._VisitedTables or{}
local K=z._SharedTableLarpAsRegTable or false


local L=(H and"math.huge")or"1/0"
local M=(H and"-math.huge")or"-1/0"
local N=(A and"\n")or""
local O=(A and"\n")or" "
local P=(A and", ")or","
local Q=(A and" ")or""
local R=(A and" = ")or"="

local S=I


local T=o(" ",B)


local U
local V





local W=1


local X={}
do
local function TypeCase(Y,Z,...)
local aa=X[Y](Z,false,...)
return aa
end

local function Args(...)
local aa={}

for Y,Z in d,{...}do
aa[#aa+1]=TypeCase(
s(Z),
Z
)
end

return r(aa,P)
end


local function Params(aa,Y)
return"(function(p, t) for n, v in next, t do p[n] = v end return p end)("..
r({aa,TypeCase("table",Y)},P)..
")"
end

X.number=function(aa,Y)


if Y and aa==W then

W=W+1
return nil,true
end


if aa==1/0 then
return L
elseif aa==-1/0 then
return M
end


return k("%.14g",aa)
end

X.string=function(aa,Y)
if Y and not t[aa]and n(aa,v)then

return aa,true
end

return w(aa)
end



X.table=function(aa,Y,Z)

if J[aa]and D then
return"{--[[LuaEncode: Duplicate reference]]}"
end

local ab=setmetatable({},{__index=z})
do
ab.Prettify=(Y and false)or A
ab.IndentCount=(Y and((not A and B)or 1))or B
ab._StackLevel=(Y and 1)or S+1
ab._VisitedTables=J
ab._SharedTableLarpAsRegTable=(not Y and Z)
end

return LuaEncode(aa,ab)
end

X.boolean=function(aa)
return aa and"true"or"false"
end

X["nil"]=function(aa)
return"nil"
end

X["function"]=function(aa)


if E then
return aa()
end

return k(
"function()%send",
(D and" --[[LuaEncode: `options.FunctionsReturnRaw` false; can't serialize functions]] ")or
""
)
end



X.Axes=function(aa)
local ab={}
local Y={
["Enum.Axis.X"]=aa.X,
["Enum.Axis.Y"]=aa.Y,
["Enum.Axis.Z"]=aa.Z,
}

for Z,ac in d,Y do
if ac then
ab[#ab+1]=Z
end
end

return"Axes.new("..r(ab,P)..")"
end

X.BrickColor=function(aa)


return"BrickColor.new("..
((A and TypeCase("string",aa.Name))or aa.Number)..
")"
end

X.CFrame=function(aa)
return"CFrame.new("..Args(aa:components())..")"
end

X.CatalogSearchParams=function(aa)
return Params("CatalogSearchParams.new()",{
SearchKeyword=aa.SearchKeyword,
MinPrice=aa.MinPrice,
MaxPrice=aa.MaxPrice,
SortType=aa.SortType,
CategoryFilter=aa.CategoryFilter,
BundleTypes=aa.BundleTypes,
AssetTypes=aa.AssetTypes
})
end

X.Color3=function(aa)
return"Color3.new("..Args(aa.R,aa.G,aa.B)..")"
end

X.ColorSequence=function(aa)
return"ColorSequence.new("..TypeCase("table",aa.Keypoints)..")"
end

X.ColorSequenceKeypoint=function(aa)
return"ColorSequenceKeypoint.new("..Args(aa.Time,aa.Value)..")"
end

X.DateTime=function(aa)
return"DateTime.fromUnixTimestamp("..aa.UnixTimestamp..")"
end



X.DockWidgetPluginGuiInfo=function(aa)

local ab=h(aa)

return"DockWidgetPluginGuiInfo.new("..
Args(

Enum.InitialDockState[n(ab,"InitialDockState:(%w+)")],

n(ab,"InitialEnabled:(%w+)")=="1",
n(ab,"InitialEnabledShouldOverrideRestore:(%w+)")=="1",

i(n(ab,"FloatingXSize:(%w+)")),
i(n(ab,"FloatingYSize:(%w+)")),

i(n(ab,"MinWidth:(%w+)")),
i(n(ab,"MinHeight:(%w+)"))
)..
")"
end


X.Enum=function(aa)
local ab=h(aa)

if n(ab,v)then
return"Enum."..ab
end
return"Enum["..w(ab).."]"
end


X.EnumItem=function(aa)
local ab=TypeCase("Enum",aa.EnumType)
local ac=aa.Name

if n(ac,v)then
return ab.."."..aa.Name
end
return ab.."["..w(ac).."]"
end


X.Enums=function(aa)
return"Enum"
end

X.Faces=function(aa)
local ab={}
local ac={
["Enum.NormalId.Top"]=aa.Top,
["Enum.NormalId.Bottom"]=aa.Bottom,
["Enum.NormalId.Left"]=aa.Left,
["Enum.NormalId.Right"]=aa.Right,
["Enum.NormalId.Back"]=aa.Back,
["Enum.NormalId.Front"]=aa.Front,
}

for Y,Z in d,ac do
if Z then
ab[#ab+1]=Y
end
end

return"Faces.new("..r(ab,P)..")"
end

X.FloatCurveKey=function(aa)
return"FloatCurveKey.new("..Args(aa.Time,aa.Value,aa.Interpolation)..")"
end

X.Font=function(aa)
return"Font.new("..Args(aa.Family,aa.Weight,aa.Style)..")"
end



X.Instance=function(aa)
if F then
local ab=x(aa,G)
if ab then
return ab
end
end

return"nil"..Q..
CommentBlock("Instance.new("..TypeCase("string",aa.ClassName)..")"..Q.."{"..
"Name:"..
Q..
w(aa.Name)..
"}")
end

X.NumberRange=function(aa)
return"NumberRange.new("..Args(aa.Min,aa.Max)..")"
end

X.NumberSequence=function(aa)
return"NumberSequence.new("..TypeCase("table",aa.Keypoints)..")"
end

X.NumberSequenceKeypoint=function(aa)
return"NumberSequenceKeypoint.new("..Args(aa.Time,aa.Value,aa.Envelope)..")"
end

X.OverlapParams=function(aa)
return Params("OverlapParams.new()",{
FilterDescendantsInstances=aa.FilterDescendantsInstances,
FilterType=aa.FilterType,
MaxParts=aa.MaxParts,
CollisionGroup=aa.CollisionGroup,
RespectCanCollide=aa.RespectCanCollide
})
end

X.Path2DControlPoint=function(aa)
return"Path2DControlPoint.new("..Args(aa.Position,aa.LeftTangent,aa.RightTangent)..")"
end

X.PathWaypoint=function(aa)
return"PathWaypoint.new("..Args(aa.Position,aa.Action,aa.Label)..")"
end

X.PhysicalProperties=function(aa)
return"PhysicalProperties.new("..
Args(
aa.Density,
aa.Friction,
aa.Elasticity,
aa.FrictionWeight,
aa.ElasticityWeight
)..
")"
end

X.Random=function()
return"Random.new()"
end

X.Ray=function(aa)
return"Ray.new("..Args(aa.Origin,aa.Direction)..")"
end

X.RaycastParams=function(aa)
return Params("RaycastParams.new()",{
FilterDescendantsInstances=aa.FilterDescendantsInstances,
FilterType=aa.FilterType,
IgnoreWater=aa.IgnoreWater,
CollisionGroup=aa.CollisionGroup,
RespectCanCollide=aa.RespectCanCollide
})
end

X.Rect=function(aa)
return"Rect.new("..Args(aa.Min,aa.Max)..")"
end


X.Region3=function(aa)
local ab=aa.CFrame.Position
local ac=0.5*aa.Size

return"Region3.new("..
Args(
ab-ac,
ab+ac
)..
")"
end

X.Region3int16=function(aa)
return"Region3int16.new("..Args(aa.Min,aa.Max)..")"
end

X.TweenInfo=function(aa)
return"TweenInfo.new("..
Args(
aa.Time,
aa.EasingStyle,
aa.EasingDirection,
aa.RepeatCount,
aa.Reverses,
aa.DelayTime
)..
")"
end

X.RotationCurveKey=function(aa)
return"RotationCurveKey.new("..Args(aa.Time,aa.Value,aa.Interpolation)..")"
end

X.UDim=function(aa)
return"UDim.new("..Args(aa.Scale,aa.Offset)..")"
end

X.UDim2=function(aa)
return"UDim2.new("..
Args(
aa.X.Scale,
aa.X.Offset,
aa.Y.Scale,
aa.Y.Offset
)..
")"
end

X.Vector2=function(aa)
return"Vector2.new("..Args(aa.X,aa.Y)..")"
end

X.Vector2int16=function(aa)
return"Vector2int16.new("..Args(aa.X,aa.Y)..")"
end

X.Vector3=function(aa)
return"Vector3.new("..Args(aa.X,aa.Y,aa.Z)..")"
end

X.Vector3int16=function(aa)
return"Vector3int16.new("..Args(aa.X,aa.Y,aa.Z)..")"
end

X.buffer=function(aa)
return"buffer.fromstring("..w(buffer.tostring(aa))..")"
end

X.SharedTable=function(aa,ab)
local ac={}


for Y,Z in SharedTable.clone(aa,not K)do
ac[Y]=Z
end

local Y=X.table(ac,ab,true)
if K then
return Y
end
return r{"SharedTable.new(",Y,")"}
end

X.userdata=function(aa)
if j(aa)~=nil then
return"newproxy(true)"
else
return"newproxy()"
end
end
end


local aa={}

local ab=y
local ac
local Y=true


local Z={}
local ad={[ab]=""}
local ae={}

while ab do

S=I+#Z
U=(A and o(T,S))or T
V=(#U>0 and p(U,1,-B-1))or""


if Y then
aa[#aa+1]="{"
elseif d(ab,ac)==nil then
aa[#aa+1]=N..V
else
aa[#aa+1]=","
end

J[ab]=true


local af=false

for ag,ah in d,ab,ac do
local ai,aj=s(ag),s(ah)
local ak=aj=="table"
local al,am=X[ai],X[aj]

aa[#aa+1]=N..U

if al and am then
local an=false


local ao,ap,aq=e(al,ag,
true)


local ar,as
if not ak then
ar,as=e(am,ah,false)
end



if ao and(ak or(ar and as))then

if ap then
if aq then
aa[#aa+1]=ap
else
aa[#aa+1]=r{"[",ap,"]"}
end

aa[#aa+1]=R
end


if ak then
local at
if C and u[ai]and ad[ab]then
if ai=="string"and not t[ag]and n(ag,v)then
at="."..ag
else
local au=X[ai](ag)
at=r{"[",au,"]"}
end
end

if not J[ah]then
if at then
ad[ah]=ad[ab]..at
end

Z[#Z+1]={ab,ag,W}

ab=ah
ac=nil
W=1

Y=true
af=true
break
else
as=k(
"{%s}",
(D and"--[[LuaEncode: Duplicate reference]]")or""
)

if at then
ae[at]=ad[ah]
end
end
end


aa[#aa+1]=as

an=true
elseif D then


local at=k(
"LuaEncode: Failed to serialize %s of data type %s: %s",
(not ao and"key")or(not ar and"value")or"key/value",
aj,
(not ao and w(ap))or
(not ar and w(as))or
"(Failed to get error message)"
)

aa[#aa+1]=CommentBlock(at)
end

if d(ab,ag)==nil then

aa[#aa+1]=N..V
elseif an then
aa[#aa+1]=","
end
else



local an=(ai=="userdata"and"userdata")or
h(ag)
local ao=(aj=="userdata"and"userdata")or
h(ah)

aa[#aa+1]=CommentBlock(Q..
ai.."("..w(an)..")"..
":"..Q..
aj.."("..w(ao)..")"..
Q)

if d(ab,ag)==nil then
aa[#aa+1]=N..V
end
end
end


if not af then
if not A and B>0 then
aa[#aa+1]=U
end
aa[#aa+1]="}"

if#Z>0 then
local ag=Z[#Z]
Z[#Z]=nil

ab,ac,W=ag[1],ag[2],ag[3]
Y=false
else
break
end
end
end

if C then
local af={}
for ag,ah in d,ae do
af[#af+1]=U..
"t"..ag..R.."t"..ah..O
end

if#af>0 then
return r{"(function(t)",N,r(af),N,
U,"return t",O,"end)(",r(aa),")"}
end
end

return r(aa)
end

return LuaEncode end function a.b():typeof(__modImpl())local aa=a.cache.b if not aa then aa={c=__modImpl()}a.cache.b=aa end return aa.c end end do local function __modImpl()

return function(aa)
local ab=aa.Request or request
local ac=aa.ConnectWebSocket
local ad=aa.HttpService
local ae=aa.BridgeURL
local af=aa.WebSocketAvailable
local ag=aa.GetRegistrationInfo
local ah=aa.SanitizeForOutput
local ai=aa.LuaEncode

local function EncodeQueryComponent(aj)
local ak=tostring(aj or"")
local al,am=pcall(function()
return ad:UrlEncode(ak)
end)
if al and type(am)=="string"then
return am
end
return(string.gsub(ak,"([^%w%-_%.~])",function(an)
return string.format("%%%02X",string.byte(an))
end))
end

local function EmitWarning(aj)
local ak=if type(warn)=="function"then warn else print
ak(aj)
end

local function DecodeJsonSafe(aj)
return pcall(function()
return ad:JSONDecode(aj)
end)
end


local aj={};do
aj.__index=aj

function aj.BindToType(ak,al,am)
ak.Callbacks[al]=am
end

function aj.BindToTypeRaw(ak,al,am)
ak.Callbacks[al]=am
ak.RawCallbacks=ak.RawCallbacks or{}
ak.RawCallbacks[al]=true
end

function aj.CreateAlias(ak,al,am)
for an,ao in am do
ak.Callbacks[ao]=ak.Callbacks[al]
if ak.RawCallbacks and ak.RawCallbacks[al]then
ak.RawCallbacks[ao]=true
end
end
end

function aj.TrackThread(ak,al)
local am
am=task.spawn(function()
al()
if am and ak.CommandThreads then
ak.CommandThreads[am]=nil
end
end)

if ak.CommandThreads and coroutine.status(am)~="dead"then
ak.CommandThreads[am]=true
end
return am
end



function aj.MarkReplaced(ak,al)
ak.Replaced=true
ak.DisconnectReason="replaced: "..tostring(al and al.reason or"another connector took over")
ak.Connected=false
end

function aj.Destroy(ak)
ak.Connected=false
local al=coroutine.running()
for am,an in{"AliveThread","PollThread","ProbeThread"}do
local ao=ak[an]
ak[an]=nil
if ao and ao~=al then pcall(task.cancel,ao)end
end
if ak.CommandThreads then
local am=ak.CommandThreads
ak.CommandThreads={}
for an in am do
if an~=al then pcall(task.cancel,an)end
end
end
for am,an in{"MessageConnection","CloseConnection"}do
local ao=ak[an]
ak[an]=nil
if ao then pcall(function()ao:Disconnect()end)end
end
if ak.WebSocket then
local am=ak.WebSocket
ak.WebSocket=nil
pcall(function()am:Close()end)
end
if ak.Callbacks then table.clear(ak.Callbacks)end
if ak.RawCallbacks then table.clear(ak.RawCallbacks)end
end

function aj.HandleMessage(ak,al)
if ak.Callbacks[al.type]then
local am,an=pcall(function()
return ak.Callbacks[al.type](al)
end)

if am and an==nil then
return nil
end

if not am then
return ak:FormatResponse(an,al.id,true)
end

if ak.RawCallbacks and ak.RawCallbacks[al.type]then
return{
output=tostring(an),
success=true,
id=al.id
}
end

return ak:FormatResponse(an,al.id,false)
end
return nil
end

function aj.FormatResponse(ak,al,am,an)
if an then
return{
error=tostring(al),
success=false,
id=am
}
end

local ao=ah(al)
if typeof(ao)~="table"then
ao={ao}
end

return{
output=ai(ao,{
Prettify=false
}),
success=true,
id=am
}
end

function aj.IsAlive(ak)
local al,am=pcall(function()
local al
local am=false
local an=task.spawn(function()
local an,ao=pcall(ab,{
Url="http://"..ae,
Method="GET"
})

if an then
al=ao
else
ak.LastProbeError="request failed: "..tostring(ao)
end
am=true
end)
ak.ProbeThread=an

local ao=os.clock()
repeat task.wait(0.05)until am or os.clock()-ao>5
ak.ProbeThread=nil

if not am then
task.cancel(an)
ak.LastProbeError=ak.LastProbeError or("no response from http://"..ae.." within 5 seconds")
return false
end
if al==nil then
ak.LastProbeError=ak.LastProbeError or("request returned no response from http://"..ae)
return false
end


if al.StatusCode==426 or al.StatusCode==200 then
ak.LastProbeError=nil
return true
end

ak.LastProbeError="unexpected HTTP status "..tostring(al.StatusCode).." from http://"..ae.." (is this the MCP server?)"
return false
end)

if not al then
return false
end

return am
end
end


local ak=setmetatable({},{__index=aj});do
ak.__index=ak

function ak.new(al)
local am=setmetatable({},ak)


local an=0.5
local ao=5
local ap=10
local aq=0

while not am:IsAlive()do
aq+=1
if aq>=ap then
error("Failed to reach the MCP server at "..ae.." after "..ap.." attempts: "..tostring(am.LastProbeError or"unknown error"))
end
task.wait(an)
an=math.min(an*1.5,ao)
end
if al then al()end


local ar
local as
local at=false
local au=task.spawn(function()
local au,b=pcall(function()
return ac("ws://"..ae)
end)
if au then
ar=b
else
as=b
end
at=true
end)

local b=os.clock()
repeat task.wait(0.05)until at or os.clock()-b>5

if not at then
task.cancel(au)
error"WebSocket connection timed out after 5 seconds"
end
if ar==nil then
error("WebSocket connection failed: "..tostring(as or"connector returned nil"))
end

am.WebSocket=ar
am.Connected=true
am.Callbacks={}
am.ClientId=nil
am.CommandThreads={}

am.AliveThread=task.spawn(function()
local c=0
while am.Connected do
task.wait(1)
if not am.Connected then
break
end

if am:IsAlive()then
c=0
continue
end

c+=1
if c<3 then
continue
end

am.DisconnectReason="3 heartbeat checks failed in a row: "..tostring(am.LastProbeError or"unknown error")
am.Connected=false
break
end

local d=am.WebSocket
if d then
pcall(function()
d:Close()
end)
end
end)



am.MessageConnection=am.WebSocket.OnMessage:Connect(function(c)
local d,e=DecodeJsonSafe(c)
if not d or typeof(e)~="table"then
EmitWarning("[roblox-mcp] ignoring malformed WebSocket message: "..tostring(e))
return
end


if e.type=="registered"then
am.ClientId=e.clientId
return
end
if e.type=="replaced"then
am:MarkReplaced(e)
return
end

am:TrackThread(function()
local f=am:HandleMessage(e)
local g=am.WebSocket
if f and g and am.Connected then
local h,i=pcall(function()
return ad:JSONEncode(f)
end)
if h then
pcall(function()g:Send(i)end)
else
EmitWarning("[roblox-mcp] failed to encode WebSocket response: "..tostring(i))
end
end
end)
end)


am.CloseConnection=am.WebSocket.OnClose:Connect(function()
am.DisconnectReason=am.DisconnectReason or"the WebSocket was closed"
am.Connected=false
end)


local c,d=pcall(function()
am.WebSocket:Send(ad:JSONEncode(ag()))
end)
if not c then
am:Destroy()
error(d)
end

return am
end

function ak.WaitForDisconnect(al)
while al.Connected do
task.wait(0.1)
end
end
end


local al=setmetatable({},{__index=aj});do
al.__index=al

local function RegisterHTTPClient(am)
local an
local ao,ap=pcall(function()
local ao=ab{
Url="http://"..ae.."/register",
Method="POST",
Headers={["Content-Type"]="application/json"},
Body=ad:JSONEncode(ag()),
}
if not ao or ao.StatusCode~=200 then
an="HTTP /register returned status "..tostring(ao and ao.StatusCode)
return
end
if ao.Body and ao.Body~=""then
local ap,aq=DecodeJsonSafe(ao.Body)
if ap and typeof(aq)=="table"and aq.clientId~=nil then
am.ClientId=aq.clientId
else
an="HTTP /register returned invalid body: "..tostring(aq)
end
end
end)
if not ao then
an="HTTP /register failed: "..tostring(ap)
end
if an and am.LastRegisterError~=an then
am.LastRegisterError=an
EmitWarning("[roblox-mcp] "..an)
elseif am.ClientId then
am.LastRegisterError=nil
end
return am.ClientId~=nil
end

function al.new(am)
local an=setmetatable({},al)


if not am then
local ao=0.5
local ap=5
local aq=10
local ar=0

while not an:IsAlive()do
ar+=1
if ar>=aq then
error("Failed to reach the MCP server at "..ae.." after "..aq.." attempts: "..tostring(an.LastProbeError or"unknown error"))
end
task.wait(ao)
ao=math.min(ao*1.5,ap)
end
end

an.Connected=true
an.Callbacks={}
an.PollInterval=0.1
an.ClientId=nil
an.CommandThreads={}


RegisterHTTPClient(an)
local ao=os.clock()+1


an.PollThread=task.spawn(function()
local ap=0

while an.Connected do
if not an.ClientId and os.clock()>=ao then
RegisterHTTPClient(an)
ao=os.clock()+1
end
local aq=false
local ar,as=pcall(function()
local ar="http://"..ae.."/poll"
if an.ClientId then
ar=ar.."?clientId="..EncodeQueryComponent(an.ClientId)
end
local as=ab{
Url=ar,
Method="GET"
}


if as.StatusCode~=204 and as.StatusCode~=200 then
ap+=1
if ap>=3 then
an.DisconnectReason="3 polls in a row returned HTTP "..tostring(as.StatusCode)
an.Connected=false
end

return
end

ap=0


if as.Body and as.Body~=""then
local at,au=DecodeJsonSafe(as.Body)
if not at or typeof(au)~="table"then
EmitWarning("[roblox-mcp] ignoring malformed HTTP poll body: "..tostring(au))
return
end
local b={}
if au.type==nil and#au>0 then
b=au
elseif au.type~=nil then
b={au}
end

for c,d in ipairs(b)do
if d.type=="replaced"then
an:MarkReplaced(d)
break
end
aq=true
an:TrackThread(function()
local e=an:HandleMessage(d)
if e==nil or not an.Connected then return end


ab{
Url="http://"..ae.."/respond",
Method="POST",
Headers={
["Content-Type"]="application/json"
},
Body=ad:JSONEncode(e)
}
end)
end
end
end)

if not ar then
ap+=1
if ap>=3 then
an.DisconnectReason="3 polls in a row failed: "..tostring(as)
an.Connected=false
end
end

if not aq then
task.wait(an.PollInterval)
end
end
end)

return an
end

function al.WaitForDisconnect(am)
while am.Connected do
task.wait(0.1)
end
end
end


local function CreateBridge()
if af then
local am=false
local an,ao=pcall(function()
return ak.new(function()
am=true
end)
end)

if an then
return ao
end
if not am then
error(ao,0)
end
EmitWarning("[roblox-mcp] WebSocket failed, falling back to HTTP polling: "..tostring(ao))
return al.new(true)
end

return al.new(false)
end

return{
CreateBridge=CreateBridge,
}
end end function a.c():typeof(__modImpl())local aa=a.cache.c if not aa then aa={c=__modImpl()}a.cache.c=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa

function aa.new(ab)
local ac=setmetatable(ab,aa)
ac.Queue={}
ac.QueueHead=1
ac.QueueTail=0
ac.ActiveWorkers=0
ac.ManagerGeneration=0
ac.IsDestroyed=false
ac.TaskLibrary=ab.TaskLibrary or task
ac:Reset()
return ac
end

function aa.QueueOperation(ab,...)
if ab.IsDestroyed then return end
ab.QueueTail+=1
ab.Queue[ab.QueueTail]=table.pack(...)
ab:DrainQueue()
end

function aa.DrainQueue(ab,ac)
if ab.IsDestroyed then return end
if ac~=nil and ab.ManagerGeneration~=ac then return end

local ad=ab.ManagerGeneration
while ab.ActiveWorkers<ab.MaxConcurrent and ab.QueueHead<=ab.QueueTail do
local ae=ab.Queue[ab.QueueHead]
ab.Queue[ab.QueueHead]=nil
ab.QueueHead+=1
if not ae then continue end

ab.ActiveWorkers+=1
ab.TaskLibrary.defer(function()
local af=ae
while af do
if not ab.IsDestroyed and ab.ManagerGeneration==ad then
local ag,ah=pcall(
ab.MainCallback,
table.unpack(af,1,af.n)
)
if not ag then
if ab.OnError then
pcall(
ab.OnError,
ah,
table.unpack(af,1,af.n)
)
end
end
end

if ab.IsDestroyed or ab.ManagerGeneration~=ad or ab.ActiveWorkers>ab.MaxConcurrent then
break
end

if ab.QueueHead<=ab.QueueTail then
af=ab.Queue[ab.QueueHead]
ab.Queue[ab.QueueHead]=nil
ab.QueueHead+=1
else
af=nil
end
end



ab.ActiveWorkers=math.max(0,ab.ActiveWorkers-1)
ab:DrainQueue()
end)
end
end

function aa.Reset(ab)
if ab.IsDestroyed then return end
ab.Queue={}
ab.QueueHead=1
ab.QueueTail=0
ab.ManagerGeneration+=1
ab:DrainQueue()
end

function aa.SetMaxConcurrent(ab,ac)
ab.MaxConcurrent=math.max(1,math.floor(tonumber(ac)or 1))
ab:DrainQueue()
end

function aa.Destroy(ab)
if ab.IsDestroyed then return end
ab.IsDestroyed=true
table.clear(ab.Queue)
ab.QueueHead=1
ab.QueueTail=0
end

aa.Stop=aa.Destroy

return aa end function a.d():typeof(__modImpl())local aa=a.cache.d if not aa then aa={c=__modImpl()}a.cache.d=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa

local ab={
mapped=true,
failed=true,
}

local ac={
queued={mapping=true,deferred=true,awaiting_upload=true,failed=true,removed=true},
mapping={queued=true,deferred=true,awaiting_upload=true,failed=true,removed=true},
deferred={queued=true,awaiting_upload=true,failed=true,removed=true},
awaiting_upload={mapped=true,failed=true,removed=true},
mapped={removed=true},
failed={queued=true,removed=true},
removed={},
}

function aa.new()
return setmetatable({
jobs={},
instances=setmetatable({},{__mode="v"}),
total=0,
processed=0,
skipped=0,
scanErrors=0,
lastError=nil,
disabled=false,
statusDirty=false,
clientId=nil,
workers=nil,
configuredWorkers=0,
currentWorkers=0,
successesSinceWorkerAdjustment=0,
descendantConnection=nil,
initialScanRunning=false,
initialScanFinished=false,
generation=0,
session=nil,
stateVersion=0,
upload={
queue={},
head=1,
tail=0,
bytes=0,
thread=nil,
},
bridge=nil,
sourceCacheByHash={},
sourceCacheCheckedByHash={},
scriptHashByDebugId={},
},aa)
end

function aa.IsActiveSession(ad,ae,af,ag)
return(
ad.session==ae and
ad.generation==af and
ad.clientId==ag
)
end

function aa.IsFinished(ad,ae)
if ad.disabled then
return false
end
local af=ae==nil and ad.processed or ae
return ad.initialScanFinished and af>=ad.total
end

function aa.GetSyncState(ad,ae)
if ad.disabled then
return"disabled"
end
if not ad.initialScanFinished then
return"syncing"
end
local af=ae==nil and ad.processed or ae
if af<ad.total then
return"syncing"
end
local ag=ad.scanErrors or 0
if ad.total==0 then
return ag>0 and"error"or"empty"
end
if ad.skipped>=ad.total then
return"error"
end
if ad.skipped>0 or ag>0 then
return"incomplete"
end
return"complete"
end

function aa.Reset(ad,ae,af)
ad.generation+=1
ad.session=af
ad.stateVersion=0
ad.currentWorkers=ad.configuredWorkers
ad.successesSinceWorkerAdjustment=0
ad.jobs={}
ad.instances=setmetatable({},{__mode="v"})
ad.total=0
ad.processed=0
ad.skipped=0
ad.scanErrors=0
ad.lastError=nil
ad.statusDirty=true
ad.disabled=false
ad.clientId=ae
ad.scriptHashByDebugId={}
ad.sourceCacheCheckedByHash={}
ad.initialScanRunning=false
ad.initialScanFinished=false
end

function aa.EnsureJob(ad,ae)
local af=ad.jobs[ae]
if af then return af,false end

af={debugId=ae,generation=ad.generation}
ad.jobs[ae]=af
ad.total+=1
ad.stateVersion+=1
ad.statusDirty=true
return af,true
end

function aa.TrackJob(ad,ae)
local af=ad.jobs[ae]
if af and af.state~="failed"then return nil end

if not af then
af=ad:EnsureJob(ae)
else
af.generation=ad.generation
end
af.mappingAttempts=0
ad:SetJobState(af,"queued")
return af
end

function aa.TryStartMapping(ad,ae)
if ad.jobs[ae.debugId]~=ae or ae.generation~=ad.generation then return false end
if ae.state~="queued"then return false end
ad:SetJobState(ae,"mapping")
return true
end

function aa.CanDeferScanJob(ad,ae,af)
return(
ae~=nil and
ae.generation==af and
af==ad.generation and
ae.state=="queued"
)
end

function aa.SetJobState(ad,ae,af)
local ag=ae.state
if ag==af then return false end
if ag~=nil and not ac[ag][af]then
error("Invalid script mapping transition: "..tostring(ag).." -> "..tostring(af))
end

if ag=="mapped"then
ad.processed=math.max(0,ad.processed-1)
elseif ag=="failed"then
ad.processed=math.max(0,ad.processed-1)
ad.skipped=math.max(0,ad.skipped-1)
end

if af=="mapped"then
ad.processed+=1
elseif af=="failed"then
ad.processed+=1
ad.skipped+=1
elseif af=="removed"then
ad.total=math.max(0,ad.total-1)
end

ae.state=af
if ab[ag]or ab[af]or af=="removed"then
ad.stateVersion+=1
ad.statusDirty=true
end
return true
end

return aa end function a.e():typeof(__modImpl())local aa=a.cache.e if not aa then aa={c=__modImpl()}a.cache.e=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa
local ab=0

function aa.new(ac,ad,ae)
local af=math.max(0,math.floor(tonumber(ad)or 0))
local ag=math.max(af,ab+1)
ab=ag
return setmetatable({
id=ac,
startedAt=ag,
generation=ae,
revision=0,
started=false,
},aa)
end

function aa.NextRevision(ac)
ac.revision+=1
return ac.revision
end

function aa.MarkStarted(ac)
ac.started=true
end

return aa end function a.f():typeof(__modImpl())local aa=a.cache.f if not aa then aa={c=__modImpl()}a.cache.f=aa end return aa.c end end do local function __modImpl()

local aa={}

function aa.CanAttemptBuiltIn(ab,ac,ad)
return(
ab.builtinAttempted~=true and
ab.builtinDisabled~=true and
ac<=ad
)
end

function aa.MarkBuiltInAttempted(ab)
ab.builtinAttempted=true
end

function aa.DisableBuiltIn(ab)
ab.builtinAttempted=true
ab.builtinDisabled=true
ab.useDirectBuiltin=false
end

return aa end function a.g():typeof(__modImpl())local aa=a.cache.g if not aa then aa={c=__modImpl()}a.cache.g=aa end return aa.c end end do local function __modImpl()

local aa=a.g()

local ab={}

function ab.MaterializeServerFallback(ac,ad)
aa.DisableBuiltIn(ac)
if type(ac.bytecode)=="string"then
return true
end

local ae,af=ad()
if not ae then
return false,af
end

ac.bytecode=af
return true
end

return ab end function a.h():typeof(__modImpl())local aa=a.cache.h if not aa then aa={c=__modImpl()}a.cache.h=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa

function aa.new(ab,ac)
ab.configuredWorkers=ac
ab.currentWorkers=ac
return setmetatable({pipeline=ab},aa)
end

function aa.Reduce(ab)
local ac=ab.pipeline
local ad=math.max(1,math.floor(ac.currentWorkers/2))
if ad>=ac.currentWorkers then return end

ac.currentWorkers=ad
ac.successesSinceWorkerAdjustment=0
if ac.workers then
ac.workers:SetMaxConcurrent(ad)
end
end

function aa.RecordSuccess(ab)
local ac=ab.pipeline
if ac.currentWorkers>=ac.configuredWorkers then return end

ac.successesSinceWorkerAdjustment+=1
if ac.successesSinceWorkerAdjustment<100 then return end

ac.successesSinceWorkerAdjustment=0
ac.currentWorkers+=1
if ac.workers then
ac.workers:SetMaxConcurrent(ac.currentWorkers)
end
end

return aa end function a.i():typeof(__modImpl())local aa=a.cache.i if not aa then aa={c=__modImpl()}a.cache.i=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa

function aa.new(ab,ac)
ac=ac or{}
return setmetatable({
pipeline=ab,
clock=ac.Clock or os.clock,
taskLibrary=ac.TaskLibrary or task,
intervalSeconds=ac.IntervalSeconds or 30,
maxDelaySeconds=ac.MaxDelaySeconds or 300,
batchSize=ac.BatchSize or 8,
isCurrentConnector=ac.IsCurrentConnector or function()return true end,
thread=nil,
},aa)
end

function aa.Schedule(ab,ac)
local ad=math.max(0,ac.resyncRounds or 0)
local ae=math.min(
ab.intervalSeconds*(2^ad),
ab.maxDelaySeconds
)
ac.nextResyncAt=ab.clock()+ae
end

function aa.Cancel(ab,ac)
ac.nextResyncAt=nil
ac.resyncRounds=nil
end

function aa.Defer(ab,ac)
ac.nextResyncAt=ab.clock()+ab.intervalSeconds
end

function aa.GetDue(ab,ac)
ac=ac or ab.clock()
local ad={}
for ae,af in ab.pipeline.jobs do
if(
af.generation==ab.pipeline.generation and
af.state=="failed"and
type(af.nextResyncAt)=="number"and
af.nextResyncAt<=ac
)then
table.insert(ad,af)
end
end

table.sort(ad,function(ae,af)
if ae.nextResyncAt==af.nextResyncAt then
return ae.debugId<af.debugId
end
return ae.nextResyncAt<af.nextResyncAt
end)
while#ad>ab.batchSize do
table.remove(ad)
end
return ad
end

function aa.Claim(ab,ac,ad)
ad=ad or ab.clock()
if ab.pipeline.jobs[ac.debugId]~=ac then return false end
if ac.generation~=ab.pipeline.generation or ac.state~="failed"then return false end
if type(ac.nextResyncAt)~="number"or ac.nextResyncAt>ad then return false end

ac.resyncRounds=(ac.resyncRounds or 0)+1
ac.nextResyncAt=nil
ac.errorMessage=nil
return ab.pipeline:TrackJob(ac.debugId)==ac
end

function aa.Start(ab,ac)
if ab.thread then return end
ab.thread=ab.taskLibrary.spawn(function()
while ab.isCurrentConnector()do
ab.taskLibrary.wait(ab.intervalSeconds)
if not ab.isCurrentConnector()then break end
pcall(ac)
end
ab.thread=nil
end)
end

function aa.ProcessDue(ab,ac,ad)
for ae,af in ab:GetDue()do
local ag,ah=pcall(ac,af)
if not ag then
if ad then
ad(af,ah)
else
ab:Defer(af)
end
end
end
end

return aa end function a.j():typeof(__modImpl())local aa=a.cache.j if not aa then aa={c=__modImpl()}a.cache.j=aa end return aa.c end end do local function __modImpl()

local aa={}
aa.__index=aa
local ab=warn or print
local ac=3
local ad=15

local function OneLine(ae)
local af=string.gsub(tostring(ae or"unknown error"),"%s*\n+%s*"," | ")
return af
end

function aa.new(ae,af)
return setmetatable({
pipeline=ae,
failedResync=af,
},aa)
end

function aa.Publish(ae)
ae.pipeline.statusDirty=true
end

function aa.Reset(ae)
ae.failureCount=0
ae.pendingFailures=0
ae.lastFailure=nil
ae.summaryScheduled=false
end

function aa.MarkMapped(ae,af,ag)
local ah=ae.pipeline
local ai=ah.jobs[af]
if ai and(ai.state=="mapped"or ai.state=="failed"or ai.state=="removed")then
return false
end

if not ai then
ai=ah:EnsureJob(af)
end

ah:SetJobState(ai,"mapped")
if ae.failedResync then ae.failedResync:Cancel(ai)end
ai.prepared=nil
ai.script=nil
if ag~=false then ae:Publish()end
return true
end

function aa.MarkFailed(ae,af,ag,ah)
local ai=ae.pipeline
local aj=ai.jobs[af]
if aj and(aj.state=="mapped"or aj.state=="failed"or aj.state=="removed")then
return false
end

if not aj then
aj=ai:EnsureJob(af)
end

ai:SetJobState(aj,"failed")
if ae.failedResync then ae.failedResync:Schedule(aj)end
aj.errorMessage=tostring(ag or"unknown error")
aj.prepared=nil
aj.script=nil
ae:ReportFailure(af,ag)
if ah~=false then ae:Publish()end
return true
end



function aa.ReportFailure(ae,af,ag)
ae.failureCount=(ae.failureCount or 0)+1
if ae.failureCount<=ac then
ab("[roblox-mcp] could not index script "..tostring(af)..": "..OneLine(ag))
return
end

ae.pendingFailures=(ae.pendingFailures or 0)+1
ae.lastFailure=OneLine(ag)
if ae.summaryScheduled then return end
ae.summaryScheduled=true

local function flush()
ae.summaryScheduled=false
local ah=ae.pendingFailures or 0
ae.pendingFailures=0
if ah>0 then
ab(string.format(
"[roblox-mcp] %d more scripts could not be indexed (%d total). Last error: %s",
ah,ae.failureCount,tostring(ae.lastFailure)
))
end
end
if type(task)=="table"and type(task.delay)=="function"then
task.delay(ad,flush)
else
flush()
end
end

return aa end function a.k():typeof(__modImpl())local aa=a.cache.k if not aa then aa={c=__modImpl()}a.cache.k=aa end return aa.c end end do local function __modImpl()

return function(aa)
local ab=aa.Request or request
local ac=aa.ScriptMappingPipeline
local ad=aa.HttpService
local ae=aa.BridgeURL
local af=aa.JobStatus
local ag=aa.GetPlaceMetadata
local ah=aa.IsCurrentConnector or function()return true end
local ai=64
local aj=8388608
local ak=0.5
local al=5
local am=8

local function EmitWarning(an)
local ao=if type(warn)=="function"then warn else print
ao(an)
end

local function IsScriptMappingTransportReady(an)
return(
ac.bridge~=nil and
ac.bridge.Connected==true and
ac.bridge.ClientId~=nil and
ac.bridge.ClientId==an
)
end

local function UploadScriptSourceBatch(an,ao)
if not an then return false end
if not IsScriptMappingTransportReady(an)then return false end
local ap=ac.generation
local aq=ac.session
if not aq then return false end

local ar={}
local as={}
for at,au in ao or{}do
if au.kind=="remove"then
table.insert(as,au.debugId)
else
table.insert(ar,{
debugId=au.debugId,
path=au.path,
source=au.source,
scriptHash=au.scriptHash,
})
end
end

local at=#ar
local au=math.min(ac.total,ac.processed+at)
local b=ac:IsFinished(au)
local c=if type(ac.GetSyncState)=="function"
then ac:GetSyncState(au)
else(ac.disabled and"disabled"or(b and"complete"or"syncing"))
local d=aq:NextRevision()
local e
if type(ag)=="function"then
local f,g=pcall(ag)
if f and type(g)=="table"then
e=g
end
end
local f={
clientId=an,
scripts=ar,
removedScriptIds=as,
hasFinishedMapping=b,
mappingDisabled=ac.disabled==true,
mappingState=c,
scanErrors=ac.scanErrors or 0,
lastError=ac.lastError,
sourcesToMap=ac.total,
processedSources=au,
skippedSources=ac.skipped,
mappingSessionId=aq.id,
mappingSessionStartedAt=aq.startedAt,
mappingRevision=d,
beginMappingSession=not aq.started,
gameId=e and e.gameId or nil,
placeId=e and e.placeId or nil,
placeVersion=e and e.placeVersion or nil,
placeName=e and e.placeName or nil,
jobId=e and e.jobId or nil,
}
local g,h=pcall(function()
return ad:JSONEncode(f)
end)
if not g then
local i="Failed to JSON-encode script upload batch: "..tostring(h)
ac.lastError=i
EmitWarning("[roblox-mcp] "..i)
return false,d,"encode_error"
end

local i,j=pcall(ab,{
Url="http://"..ae.."/script-sources",
Method="POST",
Headers={
["Content-Type"]="application/json"
},
Body=h,
})

if not i or not j or j.StatusCode~=200 then
local k=i and type(j)=="table"and tonumber(j.StatusCode)or nil
if k==409 then
return false,d,"stale_revision",409
end
return false,d,not i and tostring(j)or("HTTP "..tostring(k)),k
end

if(
not ac:IsActiveSession(aq,ap,an)
)then
return false,d,"stale_session"
end

local k=d
if type(j.Body)=="string"and j.Body~=""then
local l,m=pcall(function()
return ad:JSONDecode(j.Body)
end)
if l and type(m)=="table"and type(m.acceptedMappingRevision)=="number"then
k=m.acceptedMappingRevision
end
end
if k~=d then return false,d end

aq:MarkStarted()
return true,d
end

local function EnqueueScriptSourceUpload(an)
an.queuedBytes=if type(an.source)=="string"then#an.source else 0
ac.upload.tail+=1
ac.upload.queue[ac.upload.tail]=an
ac.upload.bytes+=an.queuedBytes
end

local function DequeueScriptSourceUpload()
if ac.upload.head>ac.upload.tail then return nil end
local an=ac.upload.queue[ac.upload.head]
ac.upload.queue[ac.upload.head]=nil
ac.upload.head+=1
if an then ac.upload.bytes=math.max(0,ac.upload.bytes-(an.queuedBytes or 0))end
return an
end

local function ResetScriptSourceUploadQueue()
ac.upload.queue={}
ac.upload.head=1
ac.upload.tail=0
ac.upload.bytes=0
end

local function ProcessUploadTick()
if not IsScriptMappingTransportReady(ac.clientId)then
task.wait(ak)
return
end
if ac.upload.head>ac.upload.tail then
if ac.statusDirty then
local an=ac.stateVersion
local ao=UploadScriptSourceBatch(
ac.clientId,
{}
)
if ao and ac.stateVersion==an then
ac.statusDirty=false
end
end
task.wait(ak)
return
end

local an={}
local ao=0
while ac.upload.head<=ac.upload.tail and#an<ai do
local ap=ac.upload.queue[ac.upload.head]
local aq=if ap and type(ap.source)=="string"then#ap.source else 0
if#an>0 and ao+aq>aj then break end

local ar=DequeueScriptSourceUpload()
if not ar then continue end
local as=ac.jobs[ar.debugId]
local at=ar.generation==ac.generation and as~=nil
local au=at and(
(ar.kind=="source"and as.state=="awaiting_upload")or
(ar.kind=="remove"and as.state=="removed")
)
if au then
table.insert(an,ar)
ao+=aq
end
end
if#an==0 then
task.wait()
return
end

local ap=ac.stateVersion local
aq, ar, as, at=UploadScriptSourceBatch(ac.clientId,an)
if aq then
local au=0
for b,c in an do
if c.kind=="source"and c.generation==ac.generation then
if af:MarkMapped(c.debugId,false)then
au+=1
end
end
end
ac.statusDirty=
ac.stateVersion~=ap+au
elseif at==409 then

ac.statusDirty=true
for au=#an,1,-1 do
local b=an[au]
if b.generation~=ac.generation then
continue
end
b.attempts=(b.attempts or 0)+1
if b.attempts>=al then
if b.kind=="source"then
af:MarkFailed(
b.debugId,
"Source upload superseded by stale revision after "..tostring(b.attempts).." attempts.",
false
)
end
else
EnqueueScriptSourceUpload(b)
end
end
task.wait(ak)
elseif as=="encode_error"then
local au=false
local b=false
for c=#an,1,-1 do
local d=an[c]
if d.generation~=ac.generation then
continue
end
if d.kind=="source"then
local e=(#an>1)and pcall(function()
return ad:JSONEncode{
debugId=d.debugId,
path=d.path,
source=d.source,
scriptHash=d.scriptHash,
}
end)
if e then
EnqueueScriptSourceUpload(d)
else
b=true
au=af:MarkFailed(
d.debugId,
"Source could not be JSON-encoded (invalid UTF-8 or payload).",
false
)or au
end
else
d.attempts=(d.attempts or 0)+1
if d.attempts<al then
EnqueueScriptSourceUpload(d)
else
b=true
EmitWarning("[roblox-mcp] dropping unencodable script removal for "..tostring(d.debugId))
end
end
end
if not b and#an>1 then

ac.lastError=nil
for c,d in an do
if d.generation==ac.generation and d.kind=="source"then
d.attempts=(d.attempts or 0)+1
if d.attempts>=al then
au=af:MarkFailed(
d.debugId,
"Batch could not be JSON-encoded after "..tostring(d.attempts).." attempts.",
false
)or au
end
end
end
end
if au then af:Publish()end
else
local au=false
for b=#an,1,-1 do
local c=an[b]
if c.generation~=ac.generation then
continue
end

c.attempts=(c.attempts or 0)+1
if c.attempts>=al then
if c.kind=="source"then
au=af:MarkFailed(
c.debugId,
"Source upload failed after "..tostring(c.attempts).." attempts: "..tostring(as or"unknown error"),
false
)or au
else
ac.lastError="Script removal upload failed after "..tostring(c.attempts).." attempts."
EmitWarning("[roblox-mcp] dropping script removal for "..tostring(c.debugId).." after "..tostring(c.attempts).." failed attempts")
end
else
EnqueueScriptSourceUpload(c)
end
end
if au then af:Publish()end
local b=an[1]and an[1].attempts or 1
task.wait(math.min(2^math.max(0,b-1),am))
end

task.wait()
end

local function StartUploadQueue()
if ac.upload.thread then return end

ac.upload.thread=task.spawn(function()
while ah()do
local an,ao=pcall(ProcessUploadTick)
if not an then
local ap="Upload queue tick failed: "..tostring(ao)
ac.lastError=ap
EmitWarning("[roblox-mcp] "..ap)
task.wait(ak)
end
end
ac.upload.thread=nil
end)
end

return{
EnqueueScriptSourceUpload=EnqueueScriptSourceUpload,
IsScriptMappingTransportReady=IsScriptMappingTransportReady,
ResetScriptSourceUploadQueue=ResetScriptSourceUploadQueue,
StartUploadQueue=StartUploadQueue,
UploadQueueMaxBytes=33554432,
}
end end function a.l():typeof(__modImpl())local aa=a.cache.l if not aa then aa={c=__modImpl()}a.cache.l=aa end return aa.c end end do local function __modImpl()

local aa=30
local ab=4
local ac=40
local ad=1200
local ae=2000

local af={
"ReplicatedStorage",
"Workspace",
"ReplicatedFirst",
"StarterGui",
"StarterPlayer",
"StarterPack",
"Lighting",
"Teams",
}

local ag={
RemoteEvent=true,
UnreliableRemoteEvent=true,
RemoteFunction=true,
BindableEvent=true,
BindableFunction=true,
}

return function(ah)
local ai=ah.Request or request
local aj=ah.HttpService
local ak=ah.BridgeURL
local al=ah.MarketplaceService
local am=ah.RobloxReplicatedStorage
local an=ah.Compatibility
local ao=ah.ScriptMappingPipeline
local ap=ah.CoreGui
local aq=ah.CorePackages
local ar=ah.Game or game
local as=ah.TaskLibrary or task local at=
ah.Clock or os.clock
local au=ah.IsCurrentConnector or function()return true end
local b=tonumber(ah.IntervalSeconds)or aa
local c=math.max(0,math.min(math.floor(tonumber(ah.MaxDepth)or ab),8))
local d=math.max(1,math.min(math.floor(tonumber(ah.MaxChildren)or ac),200))
local e=math.max(1,math.min(math.floor(tonumber(ah.MaxNodes)or ad),5000))
local f=math.max(1,math.min(math.floor(tonumber(ah.MaxRemotes)or ae),10000))
local g=ah.GetCachedProductInfo

local h={}
local i={}
local j={}
local k
local l
local m
local n=false
local o
local p

local function EmitWarning(q)
local r=if type(warn)=="function"then warn else print
r(q)
end

local function WarnOnce(q)
if o==q then return end
o=q
EmitWarning("[roblox-mcp] "..q)
end

local function SafeProp(q,r,s)
if q==nil then return s end
local t,u=pcall(function()return q[r]end)
if t and u~=nil then return u end
return s
end

local function LookupProductInfo(q)
if type(q)~="number"or q<=0 then
return nil
end
if type(g)=="function"then
return g(q)
end
if h[q]~=nil then
return h[q]
end
if not al then
return nil
end
local r,s=pcall(function()
return al:GetProductInfo(q)
end)
if r and type(s)=="table"then
h[q]=s
return s
end
return nil
end

local function GetServerType(q)
local r=tostring(q or"")
if i[r]~=nil then
return i[r]
end
local s="Unknown"
if am then
local t,u=pcall(function()
return am.GetServerType:InvokeServer()
end)
if t and u~=nil then
s=tostring(u)
end
end
i[r]=s
return s
end

local function IsRobloxInternal(q)
local r,s=pcall(function()return q.RobloxLocked end)
if r and s==true then return true end
if ap then
local t,u=pcall(function()return q:IsDescendantOf(ap)end)
if t and u then return true end
end
if aq then
local t,u=pcall(function()return q:IsDescendantOf(aq)end)
if t and u then return true end
end
return false
end

local function GetServiceSafe(q)
local r,s=pcall(function()
return ar:GetService(q)
end)
if r and s~=nil then return s end
return nil
end

local function ResetIfTargetChanged(q)
local r=tonumber(SafeProp(ar,"GameId",0))or 0
local s=tonumber(SafeProp(ar,"PlaceId",0))or 0
local t=tostring(r)..":"..tostring(s)
if k~=q or l~=t then
k=q
l=t
j={}
m=nil
n=false
o=nil
end
end

local function CollectGameInfo()
local q=tonumber(SafeProp(ar,"GameId",0))or 0
local r=tonumber(SafeProp(ar,"PlaceId",0))or 0
local s=tonumber(SafeProp(ar,"PlaceVersion",0))or 0
local t=tostring(SafeProp(ar,"JobId",""))
local u=LookupProductInfo(r)
local v=(u and type(u.Name)=="string"and u.Name~="")
and u.Name
or"Unknown"
local w=(u and type(u.Creator)=="table")and u.Creator or nil
local x
if an and type(an.Info)=="table"then
x={
name=an.Info.name,
version=an.Info.version,
environment=an.Info.environment,
available=an.Info.available,
}
end
return{
gameId=q,
gameName=v,
placeId=r,
placeName=v,
placeVersion=s,
jobId=t,
serverType=GetServerType(t),
creator=w and w.Name or nil,
creatorId=w and w.CreatorTargetId or nil,
executor=x,
}
end

local function CollectRemotes()
local q=0
for r in j do
q+=1
end

for r,s in af do
if q>=f then break end
local t=GetServiceSafe(s)
if not t then continue end
local u,v=pcall(function()
return t:GetDescendants()
end)
if not u or type(v)~="table"then continue end
for w,x in v do
if q>=f then break end
local y,z=pcall(function()return x.ClassName end)
if not y or not ag[z]then continue end
if IsRobloxInternal(x)then continue end
local A,B=pcall(function()return x:GetFullName()end)
if not A or type(B)~="string"or B==""then continue end
if j[B]==nil then
q+=1
end
j[B]=z
end
end

local r={}
for s,t in j do
table.insert(r,{path=s,className=t})
end
table.sort(r,function(s,t)
if s.path==t.path then
return s.className<t.className
end
return s.path<t.path
end)
return r
end

local function CollectHierarchy()
local q=e
local r={}

local function buildNode(s,t)
if t>c or q<=0 then
return nil
end
if IsRobloxInternal(s)then
return nil
end
local u,v=pcall(function()
return s:GetChildren()
end)
if not u or type(v)~="table"then
v={}
end
local w=#v
q-=1

local x={
name=tostring(SafeProp(s,"Name","")),
className=tostring(SafeProp(s,"ClassName","Instance")),
childCount=w,
}
if t<c and w>0 and q>0 then
local y={}
local z=0
for A,B in v do
if z>=d or q<=0 then break end
local C=buildNode(B,t+1)
if C then
table.insert(y,C)
z+=1
end
end
if#y>0 then
x.children=y
end
if z<w then
x.truncatedAt=z
end
elseif w>0 then
x.truncatedAt=0
end
return x
end

for s,t in af do
if q<=0 then break end
local u=GetServiceSafe(t)
if not u then continue end
local v=buildNode(u,0)
if v then
r[t]=v
end
end

return r,e-q
end

local function BuildSnapshotPayload(q)
ResetIfTargetChanged(q)
local r=CollectGameInfo()
local s=CollectRemotes()
local t,u=CollectHierarchy()
local v={
clientId=q,
gameId=r.gameId,
gameName=r.gameName,
placeId=r.placeId,
placeName=r.placeName,
placeVersion=r.placeVersion,
jobId=r.jobId,
gameInfo=r,
remotes=s,
hierarchy=t,
}
local w=s[1]and s[1].path or""
local x=s[#s]and s[#s].path or""
local y=table.concat({
tostring(q),
tostring(r.gameId),
tostring(r.placeId),
tostring(r.placeVersion),
tostring(r.jobId),
tostring(r.placeName),
tostring(#s),
w,
x,
tostring(u),
},"|")
return v,y
end

local function IsTransportReady(q)
if not q or not au()then return false end
if ao and ao.bridge~=nil then
return ao.bridge.Connected==true
and(ao.bridge.ClientId==nil or ao.bridge.ClientId==q)
end
return true
end

local function SendSnapshot(q,r)
if not IsTransportReady(q)then return false end
local s,t,u=pcall(BuildSnapshotPayload,q)
if not s then
WarnOnce("place snapshot collect failed: "..tostring(t))
return false
end
if not r and u==m then
return true,"unchanged"
end
local v,w=pcall(function()
return aj:JSONEncode(t)
end)
if not v then
WarnOnce("place snapshot encode failed: "..tostring(w))
return false
end
local x,y=pcall(ai,{
Url="http://"..ak.."/place-snapshot",
Method="POST",
Headers={["Content-Type"]="application/json"},
Body=w,
})
if not x then
WarnOnce("place snapshot upload failed: "..tostring(y))
return false
end
local z=type(y)=="table"and tonumber(y.StatusCode)or nil
if z~=200 then
WarnOnce("place snapshot upload returned HTTP "..tostring(z))
return false
end
m=u
o=nil
return true
end

local function Start(q)
if not q or not au()then return end
ResetIfTargetChanged(q)
if p then return end

p=as.spawn(function()
pcall(SendSnapshot,k,true)
while au()do
as.wait(b)
if not au()then break end
local r=ao~=nil
and ao.initialScanFinished==true
local s=r and not n
if r then
n=true
end
if k then
pcall(SendSnapshot,k,s)
end
end
p=nil
end)
end

return{
BuildSnapshotPayload=BuildSnapshotPayload,
CollectGameInfo=CollectGameInfo,
CollectHierarchy=CollectHierarchy,
CollectRemotes=CollectRemotes,
SendSnapshot=SendSnapshot,
Start=Start,
}
end end function a.m():typeof(__modImpl())local aa=a.cache.m if not aa then aa={c=__modImpl()}a.cache.m=aa end return aa.c end end do local function __modImpl()

return function(aa)
local ab=aa.Request or request
local ac=aa.ScriptMappingPipeline
local ad=aa.HttpService
local ae=aa.BridgeURL
local af=aa.StripDecompilerBanner
local ag=aa.base64_encode
local ah=aa.BuiltInDecompile
local ai=aa.GetScriptHash
local aj=aa.DecompilerAttemptState
local ak=aa.PreparedScript
local al=aa.Concurrency
local am=256
local an=2
local ao=3
local ap=8
local aq=65
local ar={
providerId=nil,
expiresAt=0,
refreshToken=nil,
blockedBuiltinUntil=0,
}
local as={
startedAt=nil,
lastAt=nil,
samples=0,
lastReportAt=0,
revision=0,
}

local function RunWithTimeout(at,au)
local b=false
local c=false
local d

local e=task.spawn(function()
c,d=pcall(au)
b=true
end)

local f=os.clock()+at
while not b and os.clock()<f do
task.wait(0.05)
end

if not b then
pcall(task.cancel,e)
return false,"Timed out after "..tostring(at).."s."
end

if not c then
return false,d
end

return true,d
end

local function RememberScriptSourceForHash(at,au)
if type(at)~="string"or at==""then return false end
if type(au)~="string"or au==""then return false end

ac.sourceCacheByHash[at]=au
ac.sourceCacheCheckedByHash[at]=true
return true
end

local function ReadScriptHash(at)
if type(ai)~="function"then return nil end

local au,b=RunWithTimeout(an,function()
return ai(at)
end)

if not au or type(b)~="string"or b==""then
return nil
end

return b
end

local function GetScriptHashForInstance(at)
local au=at:GetDebugId()
local b=ac.scriptHashByDebugId[au]
if type(b)=="string"and b~=""then
return b
end

local c=ReadScriptHash(at)
if c then
ac.scriptHashByDebugId[au]=c
end
return c
end

local function FetchCachedScriptSourceBatch(at,au)
if#au==0 then return true end

local b,c=pcall(ab,{
Url="http://"..ae.."/script-source-cache",
Method="POST",
Headers={
["Content-Type"]="application/json",Accept=
"application/json",
},
Body=ad:JSONEncode{
clientId=at,
hashes=au,
},
})

if not b or type(c)~="table"or c.StatusCode~=200 or type(c.Body)~="string"then
return false
end

local d,e=pcall(function()
return ad:JSONDecode(c.Body)
end)
if not d or type(e)~="table"or type(e.sources)~="table"then
return false
end

for f,g in ipairs(e.sources)do
if type(g)=="table"then
RememberScriptSourceForHash(g.scriptHash,g.source)
end
end

return true
end

local function FetchCachedScriptSources(at,au)
if type(ab)~="function"then return end
if type(at)~="string"or at==""then return end
if type(au)~="table"then return end

local b={}
local c={}
local function flush()
local d=FetchCachedScriptSourceBatch(at,b)
if d then
for e,f in b do
ac.sourceCacheCheckedByHash[f]=true
end
end
table.clear(b)
end

for d,e in ipairs(au)do
if(
type(e)=="string"and
e~=""and
not ac.sourceCacheByHash[e]and
not ac.sourceCacheCheckedByHash[e]and
not c[e]
)then
c[e]=true
table.insert(b,e)
if#b>=am then
flush()
end
end
end

flush()
end

local function ReadScriptBytecode(at)
local au,b=RunWithTimeout(ao,function()
return getscriptbytecode(at)
end)
if not au or b==nil then
return false,b or"Failed to read script bytecode."
end
return true,b
end

local function TryBuiltInDecompile(at)
if type(ah)~="function"then
return nil,0,"Executor built-in decompile is unavailable.",false
end

local au=os.clock()
local b,c=RunWithTimeout(ap,function()
return ah(at)
end)
local d=math.floor((os.clock()-au)*1000)
if not b then
local e=tostring(c or"Built-in decompile failed.")
return nil,d,e,string.find(e,"Timed out",1,true)~=nil
end
if type(c)~="string"or c==""then
return nil,d,"Built-in decompile returned no source.",false
end

return af(c),d
end

local function IsActiveMappingContext(at,au)
return(
at==ac.generation and
au~=nil and
au==ac.clientId
)
end

local function RefreshDecompilerPlan(at,au,b)
au=au or ac.generation
b=b or ac.clientId
if not IsActiveMappingContext(au,b)then return nil end
local c=os.clock()
if not at and ar.expiresAt>c then
return ar.providerId
end
if ar.refreshToken then
local d=c+2
repeat task.wait()until not ar.refreshToken or os.clock()>=d
return ar.providerId
end
if type(ab)~="function"then return nil end

local d={}
ar.refreshToken=d

local e,f=RunWithTimeout(5,function()
return ab{
Url="http://"..ae.."/decompile-plan?clientId="..ad:UrlEncode(b),
Method="GET",
Headers={Accept=
"application/json",
},
}
end)
if ar.refreshToken~=d then return nil end
ar.refreshToken=nil
if not IsActiveMappingContext(au,b)then return nil end
if not e or type(f)~="table"or f.StatusCode~=200 or type(f.Body)~="string"then
ar.providerId=nil
ar.expiresAt=c+0.25
return nil
end

local g,h=pcall(function()
return ad:JSONDecode(f.Body)
end)
if not g or type(h)~="table"then
ar.providerId=nil
ar.expiresAt=c+0.25
return nil
end

ar.providerId=if type(h.providerId)=="string"then h.providerId else nil
local i=math.max(0.25,math.min((tonumber(h.ttlMs)or 1000)/1000,5))
ar.expiresAt=os.clock()+i
return ar.providerId
end

local function ShouldUseDirectBuiltIn(at,au,b)
if at~="builtin"then return false end
if ar.blockedBuiltinUntil>os.clock()then return false end
return type(ah)=="function"and RefreshDecompilerPlan(false,au,b)=="builtin"
end

local function PostBuiltInObservation(at,au,b)
if not IsActiveMappingContext(au,b)then return end
local c=ac.session
if not c then return end
as.revision+=1
at.clientId=b
at.providerId="builtin"
at.observationSessionId=c.id
at.observationSessionStartedAt=c.startedAt
at.observationRevision=as.revision
at.beginObservationSession=true
task.defer(function()
if not IsActiveMappingContext(au,b)then return end
pcall(ab,{
Url="http://"..ae.."/decompiler-observations",
Method="POST",
Headers={
["Content-Type"]="application/json",Accept=
"application/json",
},
Body=ad:JSONEncode(at),
})
end)
end

local function ReportBuiltInDecompileSuccess(at,au,b)
if not IsActiveMappingContext(au,b)then return end
local c=os.clock()
if as.lastAt==nil or c-as.lastAt>2 then
as.startedAt=c
as.samples=0
end

as.lastAt=c
as.startedAt=as.startedAt or c
as.samples+=1
if c-as.startedAt<0.25 then return end
if c-as.lastReportAt<0.5 then return end
as.lastReportAt=c

local d=math.max(0.001,c-as.startedAt)
PostBuiltInObservation({
latencyMs=at,
successCount=as.samples,
throughputPerSecond=as.samples/d,
throughputWindowMs=d*1000,
throughputSamples=as.samples,
},au,b)
end

local function ReportBuiltInDecompileFailure(at,au,b,c,d)
if not IsActiveMappingContext(c,d)then return end
ar.providerId=nil
ar.expiresAt=0
ar.blockedBuiltinUntil=os.clock()+5
if b==true then al:Reduce()end
PostBuiltInObservation({
latencyMs=au,
errorMessage=tostring(at or"Built-in decompile failed."),
timedOut=b==true,
},c,d)
end

local function RequestServerDecompile(at,au,b,c)
if type(ab)~="function"then
return nil,"request function is unavailable"
end

au=if type(au)=="table"then au else{}
local d={
clientId=c,
bytecode=ag(at),
builtinAvailable=type(ah)=="function",
}
if type(au.builtinSource)=="string"then
d.builtinSource=au.builtinSource
end
if type(au.builtinLatencyMs)=="number"then
d.builtinLatencyMs=au.builtinLatencyMs
end
if type(au.requestedProvider)=="string"then
d.requestedProvider=au.requestedProvider
end
if type(au.disabledProviders)=="table"then
d.disabledProviders=au.disabledProviders
end

local e,f=RunWithTimeout(aq,function()
return ab{
Url="http://"..ae.."/decompile",
Method="POST",
Headers={
["Content-Type"]="application/json",Accept=
"application/json",
},
Body=ad:JSONEncode(d),
}
end)
if not e then
return nil,tostring(f)
end

if type(f)~="table"or type(f.Body)~="string"then
return nil,"Decompile server returned no response body."
end

local g,h=pcall(function()
return ad:JSONDecode(f.Body)
end)
if not g or type(h)~="table"then
return nil,"Decompile server returned invalid JSON."
end

local i
if type(h.attemptedProviders)=="table"and type(h.attemptedProviders[1])=="string"then
i=h.attemptedProviders[1]
end

if h.ok==true and type(h.source)=="string"and h.source~=""then
return af(h.source),nil,false,i
end
if h.needsBuiltin==true and h.providerId=="builtin"then
return nil,nil,true,i
end

if type(h.error)=="string"and h.error~=""then
return nil,h.error,false,i
end
if type(h.attempts)=="table"then
return nil,table.concat(h.attempts,"\n\n"),false,i
end

return nil,"Decompile server failed without a detailed error.",false,i
end

local function PrepareScriptForMapping(at,au,b,c,d)
b=b or ac.generation
c=c or ac.clientId
local e=at:GetDebugId()
local f=GetScriptHashForInstance(at)
if au and f then
FetchCachedScriptSources(c,{f})
end

local g=f and ac.sourceCacheByHash[f]or nil
if g then
return{
debugId=e,
scriptHash=f,
source=g,
}
end

local h=RefreshDecompilerPlan(false,b,c)
local i=d or h
local j=d=="builtin"
if j or ShouldUseDirectBuiltIn(i,b,c)then
return{
debugId=e,
scriptHash=f,
retryProviderId=d,
useDirectBuiltin=true,
forceDirectBuiltinRetry=j,
}
end

local k,l=ReadScriptBytecode(at)
if not k then
return nil,l
end

return{
debugId=e,
scriptHash=f,
bytecode=l,
retryProviderId=d,
}
end

local function BuildServerOptions(at,au)
local b={}
if type(at.retryProviderId)=="string"then
b.requestedProvider=at.retryProviderId
end
if type(au)=="table"then
for c,d in au do
b[c]=d
end
end
return if next(b)==nil then nil else b
end

local function TakeRetryServerOptions(at,au)
local b=BuildServerOptions(at,au)
at.retryProviderId=nil
return b
end

local function DecompileScriptSource(at,au,b,c)
b=b or ac.generation
c=c or ac.clientId
local d
if not au then
au,d=PrepareScriptForMapping(at,true,b,c)
end
if not au then
return nil,d or"Failed to prepare script for decompile.",nil,nil
end

if type(au.source)=="string"and au.source~=""then
return au.source,nil,au.scriptHash,au
end
if au.useDirectBuiltin==true then
local e=au.forceDirectBuiltinRetry==true or
aj.CanAttemptBuiltIn(
au,
ar.blockedBuiltinUntil,
os.clock()
)
if e then
au.retryProviderId=nil
au.forceDirectBuiltinRetry=nil
au.initialProviderId=au.initialProviderId or"builtin"
aj.MarkBuiltInAttempted(au)
local f,g,h,i=TryBuiltInDecompile(at)
if f then
ReportBuiltInDecompileSuccess(g,b,c)
if au.scriptHash then
RememberScriptSourceForHash(au.scriptHash,f)
end
return f,nil,au.scriptHash,au
end

aj.DisableBuiltIn(au)
ReportBuiltInDecompileFailure(h,g,i,b,c)
end
local f,g=ak.MaterializeServerFallback(au,function()
return ReadScriptBytecode(at)
end)
if not f then
return nil,g,au.scriptHash,au
end
end

if type(au.bytecode)~="string"then
return nil,"Prepared script is missing bytecode.",au.scriptHash,au
end

local e=TakeRetryServerOptions(
au,
if au.builtinDisabled==true then{disabledProviders={"builtin"}}else nil
)
local f,g,h,i=RequestServerDecompile(
au.bytecode,
e,
b,
c
)
if not au.initialProviderId and type(i)=="string"then
au.initialProviderId=i
end
if h then
local j=aj.CanAttemptBuiltIn(
au,
ar.blockedBuiltinUntil,
os.clock()
)
if j then
aj.MarkBuiltInAttempted(au)
local k,l,m,n=TryBuiltInDecompile(at)
if k then
ReportBuiltInDecompileSuccess(l,b,c)
f,g=RequestServerDecompile(au.bytecode,BuildServerOptions(au,{
requestedProvider="builtin",
builtinSource=k,
builtinLatencyMs=l,
}),b,c)
else
aj.DisableBuiltIn(au)
ReportBuiltInDecompileFailure(m,l,n,b,c)
f,g=RequestServerDecompile(au.bytecode,BuildServerOptions(au,{
disabledProviders={"builtin"},
}),b,c)
end
else
aj.DisableBuiltIn(au)
f,g=RequestServerDecompile(au.bytecode,BuildServerOptions(au,{
disabledProviders={"builtin"},
}),b,c)
end
end
if not f then
return nil,g,au.scriptHash,au
end

if au.scriptHash then
RememberScriptSourceForHash(au.scriptHash,f)
end
return f,nil,au.scriptHash,au
end

local function ResetDecompilerClient()
ar.providerId=nil
ar.expiresAt=0
ar.refreshToken=nil
ar.blockedBuiltinUntil=0
as.startedAt=nil
as.lastAt=nil
as.samples=0
as.lastReportAt=0
as.revision=0
end

return{
DecompileScriptSource=DecompileScriptSource,
FetchCachedScriptSources=FetchCachedScriptSources,
GetScriptHashForInstance=GetScriptHashForInstance,
PrepareScriptForMapping=PrepareScriptForMapping,
RefreshDecompilerPlan=RefreshDecompilerPlan,
ResetDecompilerClient=ResetDecompilerClient,
TakeRetryServerOptions=TakeRetryServerOptions,
}
end end function a.n():typeof(__modImpl())local aa=a.cache.n if not aa then aa={c=__modImpl()}a.cache.n=aa end return aa.c end end do local function __modImpl()

return function(aa)
local ab=aa.ScriptMappingPipeline
local ac=aa.WorkerPool
local ad=aa.UploadSession
local ae=aa.GenerateSessionGuid
local af=aa.CoreGui
local ag=aa.CorePackages
local ah=aa.ScriptContext
local ai=aa.getnilinstances
local aj=aa.WorkerCount
local ak=aa.Concurrency
local al=aa.JobStatus
local am=aa.FailedResync
local an=aa.UploadClient
local ao=aa.DecompilerClient
local ap=aa.IsCurrentConnector or function()return true end
local aq=an.EnqueueScriptSourceUpload
local ar=an.IsScriptMappingTransportReady
local as=an.ResetScriptSourceUploadQueue
local at=ao.DecompileScriptSource
local au=ao.FetchCachedScriptSources
local b=ao.GetScriptHashForInstance
local c=ao.PrepareScriptForMapping
local d=ao.RefreshDecompilerPlan
local e=ao.ResetDecompilerClient
local f=4
local g=8
local h=5
local i=16
local j=256
local k=0
local l

local function EmitWarning(m)
local n=if type(warn)=="function"then warn else print
n(m)
end

local function RecordScanError(m)
local n=tostring(m or"unknown scan error")
ab.scanErrors=(ab.scanErrors or 0)+1
ab.lastError=n
if ab.scanErrors<=3 then
EmitWarning("[roblox-mcp] script scan error: "..n)
end
end

local function GetDataModelScripts()
local m,n=pcall(function()return game:QueryDescendants"LuaSourceContainer"end)
if m and type(n)=="table"and#n>0 then return n end
local o={}
for p,q in game:GetDescendants()do
local r,s=pcall(function()return q:IsA"LuaSourceContainer"end)
if r and s then table.insert(o,q)end
end
return o
end

local function PublishCurrentMappingStatus()
al:Publish()
end

local function RemoveScriptFromMapping(m,n)
local o=ab.jobs[m]
if n~=ab.generation or not o or o.state=="removed"then return end

ab.instances[m]=nil
ab:SetJobState(o,"removed")
o.script=nil
o.prepared=nil
aq{
kind="remove",
debugId=m,
generation=n,
attempts=0,
}
end

local function AttachScriptToMappingJob(m,n)
m.script=n
ab.instances[m.debugId]=n
if m.destroyingConnection then return end
local o=m.generation
m.destroyingConnection=n.Destroying:Once(function()
RemoveScriptFromMapping(m.debugId,o)
end)
end

local function TrackScriptForMapping(m)
return ab:TrackJob(m)~=nil
end

local function DeferScriptMappingUntilTransport(m,n,o,p)
local q=p or m:GetDebugId()
local r=ab.jobs[q]
if o~=ab.generation or not r then return end
if r.state=="mapped"or r.state=="failed"or r.state=="removed"then return end

ab:SetJobState(r,"deferred")
AttachScriptToMappingJob(r,m)
r.prepared=n
end




local function ProviderCooldownSeconds(m)
local n
for o in string.gmatch(tostring(m or""),"[^\n]+")do
o=string.match(o,"^%s*(.-)%s*$")
if o~=""then
local p=string.match(o,"skipped: cooling down for (%d+)s")
or string.match(o,"skipped: rate limited for (%d+)s")
if not p then return nil end
n=math.min(n or math.huge,tonumber(p))
end
end
return n
end

local function RetryScriptMapping(m,n,o,p,q)
local r=q or m:GetDebugId()
local s=ab.jobs[r]
if o~=ab.generation or not s then return end
if s.state=="mapped"or s.state=="failed"or s.state=="removed"then return end
if string.find(tostring(p),"Timed out",1,true)then
ak:Reduce()
end

local t=ProviderCooldownSeconds(p)
local u
if t then

ab.decompileCooldownUntil=math.max(
ab.decompileCooldownUntil or 0,
os.clock()+t
)
u=t+math.random()*2
else
s.mappingAttempts=(s.mappingAttempts or 0)+1
if s.mappingAttempts>=f then
al:MarkFailed(r,p or"Failed to prepare or decompile script source.")
return
end
u=math.min(2^math.max(0,s.mappingAttempts-1),g)
end

ab:SetJobState(s,"queued")
AttachScriptToMappingJob(s,m)
s.prepared=n
task.delay(u,function()
if o~=ab.generation or s.generation~=o then return end
if s.state~="queued"then return end
if not ar(ab.clientId)then
DeferScriptMappingUntilTransport(m,n,o,r)
return
end

ab.workers:QueueOperation(m,n,o,r)
end)
end

local function QueueMappedScriptSource(m,n,o,p,q)
local r=q or m:GetDebugId()
local s=ab.jobs[r]
if not s then
TrackScriptForMapping(r)
s=ab.jobs[r]
elseif s.state=="failed"then
TrackScriptForMapping(r)
elseif s.state=="mapped"or s.state=="awaiting_upload"or s.state=="removed"then
return false
end

local t=m:GetFullName()
AttachScriptToMappingJob(s,m)

ab:SetJobState(s,"awaiting_upload")
aq{
kind="source",
debugId=r,
path=t,
source=n,
scriptHash=o,
attempts=0,
generation=p,
}
return true
end

local function MapScriptSource(m,n,o,p)
if o~=ab.generation then return end

local q=p or m:GetDebugId()
local r=ab.jobs[q]
if not r or r.state~="queued"then return end
if not ar(ab.clientId)then
DeferScriptMappingUntilTransport(m,n,o,q)
return
end
if not ab:TryStartMapping(r)then return end

while ab.upload.bytes>=an.UploadQueueMaxBytes do
if o~=ab.generation then return end
if not ar(ab.clientId)then
DeferScriptMappingUntilTransport(m,n,o,q)
return
end
task.wait(0.05)
end

AttachScriptToMappingJob(r,m)
local s=ab.clientId
if not n then
local t
n,t=c(
m,
true,
o,
s,
r.initialProviderId
)
if not n then
RetryScriptMapping(m,nil,o,t,q)
return
end
end
r.prepared=n
local t=(ab.decompileCooldownUntil or 0)-os.clock()
if t>0 then
task.wait(t)
if o~=ab.generation or ab.jobs[q]~=r then return end
end
local u,v,w,x=at(
m,
n,
o,
s
)
r.prepared=x
if not r.initialProviderId and x then
r.initialProviderId=x.initialProviderId
end
if not u then
RetryScriptMapping(m,x,o,v,q)
return
end
if o~=ab.generation then return end
if ab.jobs[q]~=r then return end
if r.state=="mapped"or r.state=="failed"or r.state=="removed"then return end
r.mappingAttempts=0
ak:RecordSuccess()

QueueMappedScriptSource(m,u,w,o,q)
end

l=function(m,n,o,p,q)
if p~=ab.generation or type(q)~="string"then return end
RetryScriptMapping(n,o,p,tostring(m),q)
end

ab.workers=ac.new{
MaxConcurrent=aj,
MainCallback=MapScriptSource,
OnError=l,
}

local function GetScriptByDebugId(m)
local n=ab.instances[m]
if n then
return n
end

for o,p in GetDataModelScripts()do
if p:IsA"Script"and p.RunContext==Enum.RunContext.Server then continue end
if p:GetDebugId()~=m then continue end

ab.instances[m]=p
return p
end

for o,p in ai()do
if not p:IsA"LuaSourceContainer"then continue end

if p:IsA"Script"and p.RunContext~=Enum.RunContext.Client then continue end
if p:GetDebugId()~=m then continue end

ab.instances[m]=p
return p
end

return nil
end

local function RetryFailedScripts()
if not ar(ab.clientId)then return end

am:ProcessDue(function(m)
local n=GetScriptByDebugId(m.debugId)
if not n then
am:Defer(m)
return
end
if not am:Claim(m)then return end

AttachScriptToMappingJob(m,n)
ab.workers:QueueOperation(
n,
nil,
m.generation,
m.debugId
)
end,function(m,n)
if m.state=="failed"then
am:Defer(m)
else
al:MarkFailed(
m.debugId,
"Failed to run periodic resync: "..tostring(n)
)
end
end)
end

local function StartFailedScriptResync()
am:Start(RetryFailedScripts)
end

local function IsCandidateScriptForMapping(m)
local n=(
m:IsA"Script"and(
m.RunContext==Enum.RunContext.Server or
m.RunContext==Enum.RunContext.Legacy
)
)
if n then return false end

local o=(
m.RobloxLocked or
(af and m:IsDescendantOf(af))or
(ag and m:IsDescendantOf(ag))or
(ah and m:IsDescendantOf(ah))
)
if o then return false end

local p=m:GetDebugId()
if ab.jobs[p]then return false end

return true
end

local function QueueScriptForMapping(m,n)
local o=m:GetDebugId()
if not TrackScriptForMapping(o)then return end
AttachScriptToMappingJob(ab.jobs[o],m)

al:Publish()
local p=ab.generation
if ar(ab.clientId)then
ab.workers:QueueOperation(m,n,p,o)
else
DeferScriptMappingUntilTransport(m,n,p,o)
end
end

local function ResumeDeferredScriptMappings()
if not ar(ab.clientId)then return end

for m,n in ab.jobs do
if n.generation==ab.generation and n.state=="deferred"then
ab:SetJobState(n,"queued")
ab.workers:QueueOperation(n.script,n.prepared,n.generation,m)
end
end
end

local function StartScriptMapping(m)
if not ap()then return end
if not ar(m)then return end

ab.clientId=m
d(true,ab.generation,m)

if not ab.descendantConnection then
ab.descendantConnection=game.DescendantAdded:Connect(function(n)
if not ap()then
local o=ab.descendantConnection
ab.descendantConnection=nil
if o then pcall(function()o:Disconnect()end)end
return
end
local o,p=pcall(function()
if not n:IsA"LuaSourceContainer"then return end
if not IsCandidateScriptForMapping(n)then return end
QueueScriptForMapping(n)
end)
if not o then
RecordScanError("DescendantAdded: "..tostring(p))
end
end)
end

if ab.initialScanRunning or ab.initialScanFinished then return end
ab.initialScanRunning=true
local n=ab.generation


task.spawn(function()
local o={}
local p=false
local q=0
local r,s=pcall(function()
local r={
GetDataModelScripts(),
ai()
}
local s={}

for t,u in r do
for v,w in u do
if not ap()or n~=ab.generation then return end
local x,y=pcall(function()
if not w:IsA"LuaSourceContainer"then return nil end
if not IsCandidateScriptForMapping(w)then return nil end
return w:GetDebugId()
end)
if not x then
q+=1
RecordScanError(y)
continue
end
if not y then continue end
if s[y]then continue end
s[y]=true
if not TrackScriptForMapping(y)then continue end
AttachScriptToMappingJob(ab.jobs[y],w)
table.insert(o,{script=w,debugId=y})
end
end

al:Publish()

local t={}
local u={}
local function flushPreparedScripts()
au(m,t)
for v,w in u do
if not ap()or n~=ab.generation then return end
if ar(m)then
ab.workers:QueueOperation(w.script,nil,n,w.debugId)
else
DeferScriptMappingUntilTransport(w.script,nil,n,w.debugId)
end
end
table.clear(t)
table.clear(u)
end

for v,w in o do
if not ap()or n~=ab.generation then return end
local x=b(w.script)
if x then table.insert(t,x)end
table.insert(u,w)

if#u>=j then
flushPreparedScripts()
end
if v%250==0 then task.wait()end
end
flushPreparedScripts()

p=true
end)

if not ap()or n~=ab.generation then return end
ab.initialScanRunning=false
if r and p then
k=0
if q>3 then
EmitWarning(string.format("[roblox-mcp] script scan skipped %d scripts due to errors (last: %s)",q,tostring(ab.lastError)))
end
ab.initialScanFinished=true
ab.stateVersion+=1
PublishCurrentMappingStatus()
return
end

RecordScanError(s or"script scan interrupted")
for t,u in o do
local v=ab.jobs[u.debugId]
if ab:CanDeferScanJob(v,n)then
local w,x=pcall(
DeferScriptMappingUntilTransport,
u.script,
v.prepared,
n,
u.debugId
)
if not w then
local y,z=pcall(
RetryScriptMapping,
u.script,
v.prepared,
n,
tostring(x),
u.debugId
)
if not y then
al:MarkFailed(
u.debugId,
"Scan recovery failed: "..tostring(z),
false
)
end
end
end
end

k+=1
if k>=h then
EmitWarning(string.format("[roblox-mcp] script scan aborted after %d attempts: %s",k,tostring(ab.lastError)))
for t,u in o do
local v=ab.jobs[u.debugId]
if v and v.generation==n and(v.state=="queued"or v.state=="deferred")then
al:MarkFailed(
u.debugId,
"Scan aborted after max retries: "..tostring(ab.lastError),
false
)
end
end
ab.initialScanFinished=true
ab.stateVersion+=1
PublishCurrentMappingStatus()
return
end

local t=math.min(2^math.max(0,k-1),i)
task.delay(t,function()
if not ap()or n~=ab.generation then return end
ResumeDeferredScriptMappings()
StartScriptMapping(m)
end)
end)
end

local function ResetScriptMappingState(m)
local n=ab.descendantConnection
local o=ab.jobs
local p=ab.generation+1
local q=ad.new(
ae(),
DateTime.now().UnixTimestampMillis,
p
)
if type(o)=="table"then
for r,s in o do
local t=s and s.destroyingConnection
if t then
s.destroyingConnection=nil
pcall(function()t:Disconnect()end)
end
end
end
k=0
ab.decompileCooldownUntil=nil
ab:Reset(m,q)
e()
if al and type(al.Reset)=="function"then
al:Reset()
end

if n then
pcall(function()n:Disconnect()end)
ab.descendantConnection=nil
end

if ab.workers then
ab.workers:SetMaxConcurrent(ab.currentWorkers)
ab.workers:Reset()
end

as()
end

return{
DecompileScriptSource=at,
GetScriptByDebugId=GetScriptByDebugId,
QueueMappedScriptSource=QueueMappedScriptSource,
ResetScriptMappingState=ResetScriptMappingState,
ResumeDeferredScriptMappings=ResumeDeferredScriptMappings,
StartFailedScriptResync=StartFailedScriptResync,
StartScriptMapping=StartScriptMapping,
}
end end function a.o():typeof(__modImpl())local aa=a.cache.o if not aa then aa={c=__modImpl()}a.cache.o=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.LogService
local ad=aa.Compatibility

ab:BindToType("execute",function(ae)
task.defer(function()
ad.SetThreadIdentity(ae.threadContext or 8)
local af,ag=loadstring(ae.source)
assert(af,ag)
af()
end)
end)

ab:BindToTypeRaw("get-console-output",function(ae)
local af=math.max(1,math.min(tonumber(ae.limit)or 20,200))
local ag=ae.logsOrder or"NewestFirst"
local ah=ae.filter
local ai=typeof(ah)=="string"and ah~=""
local aj=ae.summaryOnly==true

local ak=ac:GetLogHistory()
local al={}
local am=0
local an={}

local function matchesFilter(ao)
if not ai then return true end
return string.find(ao.message,ah,1,true)~=nil
end

local ao=500
local function formatLogMessage(ap)
local aq=tostring(ap or"")
if#aq>ao then
aq=string.sub(aq,1,ao)
.."…(+"..(#aq-ao).." chars omitted)"
end
return aq
end

if ag=="NewestFirst"then
for ap=#ak,1,-1 do
local aq=ak[ap]
if not matchesFilter(aq)then continue end

am+=1
local ar=aq.messageType and aq.messageType.Name or"Unknown"
an[ar]=(an[ar]or 0)+1
if#al<af then
table.insert(al,aq)
end
end
else
for ap,aq in ak do
if not matchesFilter(aq)then continue end

am+=1
local ar=aq.messageType and aq.messageType.Name or"Unknown"
an[ar]=(an[ar]or 0)+1
if#al<af then
table.insert(al,aq)
end
end
end

local ap={}
if aj then
table.insert(ap,string.format("Matched %d logs.",am))
for aq,ar in an do
table.insert(ap,string.format("%s: %d",aq,ar))
end
return table.concat(ap,"\n")
end

table.insert(ap,string.format("Displaying %d/%d logs:",#al,am))

for aq,ar in al do
table.insert(ap,string.format(
"[%s t=%s] %s",
ar.messageType.Name,tostring(ar.timestamp),
formatLogMessage(ar.message)
))
end

return table.concat(ap,"\n")
end)

ab:BindToType("get-data-by-code",function(ae)
ad.SetThreadIdentity(ae.threadContext or 8)
local af,ag=loadstring(ae.source)
assert(af,ag)
local ah=table.pack(af())

return ah
end)
end end function a.p():typeof(__modImpl())local aa=a.cache.p if not aa then aa={c=__modImpl()}a.cache.p=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.ScriptMappingPipeline
local ad=aa.GetScriptByDebugId
local ae=aa.DecompileScriptSource
local af=aa.QueueMappedScriptSource



ab:BindToType("start-script-mapping",function()
local ag=ab.ClientId or ac.clientId
if not ag or not ab.Connected then
return{status="not_ready",error="Bridge registration is not complete yet."}
end
ac.bridge=ab
if type(aa.StartUploadQueue)=="function"then
aa.StartUploadQueue()
end
if ac.clientId~=ag and type(aa.ResetScriptMappingState)=="function"then
aa.ResetScriptMappingState(ag)
end
local ah=not ac.disabled
and(ac.initialScanRunning or ac.initialScanFinished)
aa.Environment.MCP_ScriptMappingStarted=true
if ah then
return{status="already_running",total=ac.total,processed=ac.processed}
end
ac.disabled=false
ac.stateVersion+=1
aa.StartScriptMapping(ag)
aa.StartFailedScriptResync()
aa.ResumeDeferredScriptMappings()
aa.PublishScriptMappingStatus()
if type(aa.StartPlaceSnapshot)=="function"then
aa.StartPlaceSnapshot(ag)
end
print"[roblox-mcp] script indexing started for search tools"
return{status="started"}
end)

ab:BindToTypeRaw("get-script-content",function(ag)
local ah
local ai


if ag.debugId then
ai=ad(ag.debugId)
assert(ai,"No live script instance found for ScriptProxy with DebugId: "..tostring(ag.debugId))
else
aa.Compatibility.SetThreadIdentity(8)
ai=loadstring(ag.source)()

assert(typeof(ai)=="Instance","Script instance is not an instance.")
assert(ai:IsA"LuaSourceContainer","Script instance is not a LuaSourceContainer (Script, LocalScript, or ModuleScript).")
assert(not(ai:IsA"Script"and ai.RunContext==Enum.RunContext.Server),"Script instance is a Server Script.")
end

local aj
ah,_,aj=ae(
ai,
nil,
ac.generation,
ac.clientId
)
assert(ah,"Failed to decompile script.")

local ak=ai:GetDebugId()
local al=ac.jobs[ak]
if ac.clientId and not ac.disabled and(not al or al.state~="mapped")then
af(
ai,
ah,
aj,
ac.generation,
ak
)
end


local am={}
local an=1
local ao=#ah
while an<=ao do
local ap=ah:find("\n",an,true)
if ap then
table.insert(am,ah:sub(an,ap-1))
an=ap+1
else
table.insert(am,ah:sub(an))
break
end
end

local ap=#am
local aq=math.max(1,math.min(tonumber(ag.maxLines)or 200,2000))
local ar=ag.startLine and math.max(1,math.min(ag.startLine,ap))or 1
local as=ag.endLine and math.max(ar,math.min(ag.endLine,ap))or ap
local at=math.min(as,ar+aq-1)

local au={}
for b=ar,at do
table.insert(au,am[b])
end

local b=""
if at<as then
b="\n-- Output truncated to "..aq.." lines. Rerun with startLine="..(at+1).." or a tighter range to continue."
end

return"-- Lines "..ar.."-"..at.." of "..ap.."\n"..table.concat(au,"\n")..b
end)
end end function a.q():typeof(__modImpl())local aa=a.cache.q if not aa then aa={c=__modImpl()}a.cache.q=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.MarketplaceService
local ad=aa.RobloxReplicatedStorage

ab:BindToType("search-instances",function(ae)
local af=loadstring("return "..ae.root)()
local ag=af:QueryDescendants(ae.selector)

local ah=math.max(1,math.min(tonumber(ae.limit)or 20,100))
local ai={}

for aj,ak in ag do
if aj>ah then break end

local al=ak.Name
pcall(function()al=ak:GetFullName()end)

table.insert(ai,{
Name=ak.Name,
ClassName=ak.ClassName,
Path=al,
DebugId=ak:GetDebugId()
})
end

return{
count=#ag,
limited=#ag>ah,
results=ai
}
end)

ab:BindToType("get-game-info",function(ae)
local af,ag=pcall(function()return ac:GetProductInfo(game.PlaceId)end)
if not af or type(ag)~="table"then ag={}end
local ah=ag.Creator or{}
local ai="Unknown"
pcall(function()ai=ad.GetServerType:InvokeServer()end)

local aj={
PlaceId=game.PlaceId,
GameId=game.GameId,
PlaceVersion=game.PlaceVersion,
PlaceName=ag.Name,
Creator=ah.Name,
CreatorType=ah.CreatorType and tostring(ah.CreatorType)or nil,
CreatorId=ah.CreatorTargetId,
JobId=game.JobId,
ServerType=ai,
Executor=aa.Compatibility.Info,
}



if ae.includeDescription==true then
aj.PlaceDescription=ag.Description
end

return aj
end)

ab:BindToType("get-descendants-tree",function(ae)
local af=loadstring("return "..ae.root)()
assert(typeof(af)=="Instance","Root path did not resolve to a valid Instance.")

local ag=math.max(0,math.min(tonumber(ae.maxDepth)or 2,5))
local ah=math.max(1,math.min(tonumber(ae.maxChildren)or 20,30))
local ai=ae.classFilter or""
local aj=ai~=""
local ak=ae.summaryOnly==true
local al=300
local am=al
local an=false

if ak then
local ao={}
local ap=0
local aq=0

local function walk(ar,as)
if as>ag then
return
end

for at,au in ar:GetChildren()do
ap+=1
if not aj or au:IsA(ai)then
aq+=1
ao[au.ClassName]=(ao[au.ClassName]or 0)+1
end
if as<ag then
walk(au,as+1)
end
end
end

walk(af,1)

return{
Root={
Name=af.Name,
ClassName=af.ClassName,
ChildCount=#af:GetChildren(),
},
MaxDepth=ag,
ClassFilter=if aj then ai else nil,
VisitedDescendants=ap,
MatchedDescendants=aq,
ClassCounts=ao,
}
end

local function buildTree(ao,ap)
if ap>ag then
return nil
end

local aq=ao:GetChildren()
local ar={}
local as=0
local at=#aq

for au,b in aq do
if as>=ah then break end
if am<=0 then
an=true
break
end

if aj and not b:IsA(ai)then


if ap<ag then
local c=buildTree(b,ap+1)
if c and c.Children and#c.Children>0 then
table.insert(ar,c)
as+=1
end
end
continue
end

am-=1

local c={
Name=b.Name,
ClassName=b.ClassName,
ChildCount=#b:GetChildren()
}

if ap<ag and c.ChildCount>0 then
local d=buildTree(b,ap+1)
if d then
c.Children=d.Children
end
end

table.insert(ar,c)
as+=1
end

return{
Name=ao.Name,
ClassName=ao.ClassName,
ChildCount=at,
TruncatedAt=if as<at then as else nil,
Children=ar
}
end

local ao=buildTree(af,0)
if an and typeof(ao)=="table"then
ao.Note="Output capped at "..al.." nodes. Narrow with classFilter, lower maxDepth, or summaryOnly=true."
end
return ao
end)
end end function a.r():typeof(__modImpl())local aa=a.cache.r if not aa then aa={c=__modImpl()}a.cache.r=aa end return aa.c end end do local function __modImpl()











local aa={}
aa.__index=aa

local ab={
RemoteEvent="FireServer",
UnreliableRemoteEvent="FireServer",
RemoteFunction="InvokeServer",
BindableEvent="Fire",
BindableFunction="Invoke",
}
local ac={BindableEvent=true,BindableFunction=true}
local ad={RemoteEvent=true,UnreliableRemoteEvent=true}
local ae={FireServer=true,InvokeServer=true,Fire=true,Invoke=true}

local af=50
local ag=1000

local function identity(ah)
return ah
end

local function newDirectionTable()
return{Outgoing={},Incoming={}}
end

function aa.new(ah)
local ai=setmetatable({},aa)
ai.Lookup=ah.Lookup
ai.Game=ah.Game
ai.InstanceNew=ah.InstanceNew
ai.TypeOf=ah.TypeOf or typeof
ai.Clock=ah.Clock or os.clock
ai.Encode=ah.LuaEncode

ai.Enabled=true
ai.IncludeBindables=false
ai.IncludeExecutorCalls=false

ai.Logs=newDirectionTable()
ai.RemoteCounts={Outgoing=0,Incoming=0}
ai.BlockRules=newDirectionTable()
ai.IgnoreRules=newDirectionTable()

ai.OutgoingMode="unavailable"
ai.FunctionHooks=0
ai.IncomingMode="unavailable"
ai.Watched=setmetatable({},{__mode="k"})
ai.WatchedCount=0
ai.InNamecall=setmetatable({},{__mode="k"})
ai.Notes={}
return ai
end

function aa.SafeIndex(ah,ai,aj)
local ak,al=pcall(function()
return ai[aj]
end)
if ak then return al end
return nil
end

function aa.IsTarget(ah,ai,aj)
if ah.TypeOf(ai)~="Instance"then return false end
local ak=ah:SafeIndex(ai,"ClassName")
if ab[ak]~=aj then return false end
if ac[ak]and not ah.IncludeBindables then return false end
return true
end


function aa.Record(ah,ai,aj,ak,al,am)
if not ah.Enabled then return false end
local an=ah:SafeIndex(ai,"Name")or"?"
local ao=ah.BlockRules[aj][an]==true
if ah.IgnoreRules[aj][an]then return ao end

local ap=ah.Logs[aj]
local aq=ap[ai]
if not aq then
if ah.RemoteCounts[aj]>=ag then return ao end
aq={
Instance=ai,
Name=an,
ClassName=ah:SafeIndex(ai,"ClassName")or"?",
Direction=aj,
Method=ak,
Calls={},
Head=0,
TotalCalls=0,
FirstSeen=ah.Clock(),
}
ap[ai]=aq
ah.RemoteCounts[aj]+=1
end

aq.Name=an
aq.TotalCalls+=1
aq.LastSeen=ah.Clock()
aq.Head=aq.Head%af+1
aq.Calls[aq.Head]={
Number=aq.TotalCalls,
Arguments=al,
Time=aq.LastSeen,
Script=am and am.Script or nil,
IsExecutor=am and am.IsExecutor or false,
Blocked=ao,
}
return ao
end


function aa.RecentCalls(ah,ai,aj)
local ak=math.min(ai.TotalCalls,af)
aj=math.min(aj,ak)
local al={}
for am=aj-1,0,-1 do
local an=(ai.Head-am-1)%af+1
table.insert(al,ai.Calls[an])
end
return al
end

function aa.CallMeta(ah)
local ai=ah.Lookup"checkcaller"
local aj=ah.Lookup"getcallingscript"
local ak=false
if type(ai)=="function"then
local al,am=pcall(ai)
ak=al and am==true
end
local al
if type(aj)=="function"then
local am,an=pcall(aj)
if am and ah.TypeOf(an)=="Instance"then al=an end
end
return{IsExecutor=ak,Script=al}
end


function aa.InterceptOutgoing(ah,ai,aj,...)
if not ah.Enabled or not ah:IsTarget(ai,aj)then return false end
local ak=ah:CallMeta()

if ak.IsExecutor and not ah.IncludeExecutorCalls then return false end
return ah:Record(ai,"Outgoing",aj,table.pack(...),ak)
end

function aa.InstallNamecallHook(ah)
local ai=ah.Lookup"getnamecallmethod"
if type(ai)~="function"then
table.insert(ah.Notes,"getnamecallmethod is missing, so remote:FireServer() calls cannot be intercepted through __namecall.")
return false
end
local aj=ah.Lookup"newcclosure"
if type(aj)~="function"then aj=identity end
local ak=ah
local al

local function handler(am,...)
local an=ai()
if not ae[an]or not ak.Enabled then
return al(am,...)
end
if ak:InterceptOutgoing(am,an,...)then
return nil
end

local ao=coroutine.running()
ak.InNamecall[ao]=true
local ap=table.pack(pcall(al,am,...))
ak.InNamecall[ao]=nil
if not ap[1]then
error(ap[2],0)
end
return table.unpack(ap,2,ap.n)
end

local am=ah.Lookup"hookmetamethod"
if type(am)=="function"then
local an,ao=pcall(am,ah.Game,"__namecall",aj(handler))
if an and type(ao)=="function"then
al=ao
ah.OutgoingMode="namecall-hook"
return true
end
table.insert(ah.Notes,"hookmetamethod failed: "..tostring(ao))
end

local an=ah.Lookup"getrawmetatable"
if type(an)=="function"then
local ao,ap=pcall(function()
local ao=an(ah.Game)
local ap=ah.Lookup"setreadonly"
local aq=ah.Lookup"make_writeable"
al=ao.__namecall
assert(type(al)=="function","game has no __namecall")
if type(ap)=="function"then
ap(ao,false)
elseif type(aq)=="function"then
aq(ao)
end
ao.__namecall=aj(handler)
if type(ap)=="function"then pcall(ap,ao,true)end
end)
if ao then
ah.OutgoingMode="metatable"
return true
end
table.insert(ah.Notes,"raw metatable namecall swap failed: "..tostring(ap))
end
return false
end

function aa.InstallFunctionHooks(ah)
local ai=ah.Lookup"hookfunction"or ah.Lookup"replaceclosure"or ah.Lookup"detour_function"
if type(ai)~="function"then
table.insert(ah.Notes,"hookfunction is missing, so direct remote.FireServer(remote) calls are not intercepted.")
return false
end
local aj=ah.Lookup"newcclosure"
if type(aj)~="function"then aj=identity end
local ak=ah
local al={}

for am,an in ab do
local ao,ap=pcall(function()
local ao=ah.InstanceNew(am)
local ap=ao[an]
pcall(function()ao:Destroy()end)
return ap
end)
if not ao or type(ap)~="function"or al[ap]then continue end
al[ap]=true

local aq
local ar,as=pcall(ai,ap,aj(function(ar,...)
if ak.Enabled and not ak.InNamecall[coroutine.running()]then
if ak:InterceptOutgoing(ar,an,...)then
return nil
end
end
return aq(ar,...)
end))
if ar and type(as)=="function"then
aq=as
ah.FunctionHooks+=1
else
table.insert(ah.Notes,"hookfunction failed on "..am.."."..an..": "..tostring(as))
end
end
return ah.FunctionHooks>0
end

function aa.ApplyIncomingBlock(ah,ai)
local aj=ah.Watched[ai]
local ak=ah.Lookup"getconnections"
if not aj or type(ak)~="function"then return false end
local al=ah:SafeIndex(ai,"Name")or"?"
local am=ah.BlockRules.Incoming[al]==true
aj.Disabled=aj.Disabled or{}
local an={}
for ao,ap in aj.Disabled do
an[ap]=true
end
local ao=pcall(function()
if am then
for ao,ap in ak(ai.OnClientEvent)do
if ap.Function==aj.Handler then continue end
ap:Disable()
if not an[ap]then
an[ap]=true
table.insert(aj.Disabled,ap)
end
end
else


for ao,ap in aj.Disabled do
pcall(function()ap:Enable()end)
end
table.clear(aj.Disabled)
end
end)
return ao
end

function aa.Watch(ah,ai)
if ah.Watched[ai]then return end
local aj=ah:SafeIndex(ai,"ClassName")
if not ad[aj]then return end

local ak=ah
local al={}
al.Handler=function(...)
if ak:Record(ai,"Incoming","OnClientEvent",table.pack(...),nil)then

ak:ApplyIncomingBlock(ai)
end
end
local am,an=pcall(function()
return ai.OnClientEvent:Connect(al.Handler)
end)
if not am then return end
al.Connection=an
ah.Watched[ai]=al
ah.WatchedCount+=1
if ah.BlockRules.Incoming[ah:SafeIndex(ai,"Name")or"?"]then
ah:ApplyIncomingBlock(ai)
end
end

function aa.InstallIncoming(ah)
local ai=ah
local aj=pcall(function()
ah.DescendantConnection=ah.Game.DescendantAdded:Connect(function(aj)
ai:Watch(aj)
end)
end)
local ak=pcall(function()
for ak,al in ah.Game:GetDescendants()do
ai:Watch(al)
end
end)
local al=ah.Lookup"getnilinstances"
if type(al)=="function"then
pcall(function()
for am,an in al()do
ai:Watch(an)
end
end)
end
if aj or ak then
ah.IncomingMode="connections"
return true
end
table.insert(ah.Notes,"Could not scan the game for RemoteEvents.")
return false
end

function aa.Start(ah)
if ah.Started then return ah end
ah.Started=true
local ai=ah:InstallNamecallHook()
local aj=ah:InstallFunctionHooks()
if not ai and aj then
ah.OutgoingMode="function-hook"
end
ah:InstallIncoming()
return ah
end


function aa.SetRule(ah,ai,aj,ak,al)
local am=(ai=="block"and ah.BlockRules or ah.IgnoreRules)[aj]
assert(am,"Invalid direction: "..tostring(aj).." (use Incoming or Outgoing)")
assert(type(ak)=="string"and ak~="","remoteName is required")
am[ak]=al or nil

local an=0
for ao,ap in ah.Logs[aj]do
if ap.Name==ak then an+=1 end
end
local ao=true
if ai=="block"and aj=="Incoming"then
for ap in ah.Watched do
if ah:SafeIndex(ap,"Name")==ak then
ao=ah:ApplyIncomingBlock(ap)and ao
end
end
end
return an,ao
end

function aa.Clear(ah)
ah.Logs=newDirectionTable()
ah.RemoteCounts={Outgoing=0,Incoming=0}
end

local function formatIndex(ah)
if string.match(ah,"^[%a_][%w_]*$")then
return"."..ah
end
return"["..string.format("%q",ah).."]"
end

function aa.PathOf(ah,ai)
local aj={}
local ak=ai
for al=1,200 do
local am=ah:SafeIndex(ak,"Parent")
if am==nil then
return nil
end
if am==ah.Game then
local an=ah:SafeIndex(ak,"ClassName")or"Workspace"
table.insert(aj,1,string.format("game:GetService(%q)",an))
return table.concat(aj)
end
table.insert(aj,1,formatIndex(ah:SafeIndex(ak,"Name")or"?"))
ak=am
end
return nil
end

function aa.ReplayFor(ah,ai,aj)
local ak=ah:PathOf(ai.Instance)
if not ak then
return"-- "..ai.Name.." is parented to nil; find it with getnilinstances() first."
end
local al=aj.Arguments
local am={}
for an=1,al.n or#al do
am[an]=al[an]
end
local an,ao=pcall(ah.Encode,am,{Prettify=false})
if not an then
ao="{} -- arguments could not be serialized: "..tostring(ao)
end
local ap=al.n or#al
if ai.Direction=="Incoming"then
return string.format(
"local args = %s\nfiresignal(%s.OnClientEvent, table.unpack(args, 1, %d))",
ao,ak,ap
)
end
return string.format(
"local args = %s\n%s:%s(table.unpack(args, 1, %d))",
ao,ak,ai.Method,ap
)
end

function aa.Status(ah)
local ai=ah.Lookup"getconnections"
local aj,ak={},{}
for al in ah.BlockRules.Outgoing do table.insert(aj,"block "..al)end
for al in ah.IgnoreRules.Outgoing do table.insert(aj,"ignore "..al)end
for al in ah.BlockRules.Incoming do table.insert(ak,"block "..al)end
for al in ah.IgnoreRules.Incoming do table.insert(ak,"ignore "..al)end
return{
status="running",
enabled=ah.Enabled,
outgoing=ah.OutgoingMode,
outgoingFunctionHooks=ah.FunctionHooks,
outgoingBlocking=ah.OutgoingMode~="unavailable",
incoming=ah.IncomingMode,
incomingBlocking=type(ai)=="function",
remoteEventsWatched=ah.WatchedCount,
outgoingRemotes=ah.RemoteCounts.Outgoing,
incomingRemotes=ah.RemoteCounts.Incoming,
includeBindables=ah.IncludeBindables,
includeExecutorCalls=ah.IncludeExecutorCalls,
outgoingRules=aj,
incomingRules=ak,
notes=ah.Notes,
}
end

function aa.List(ah,ai)
local aj=ai.direction or"Both"
local ak=string.lower(ai.nameFilter or"")
local al=math.clamp(math.floor(tonumber(ai.limit)or 10),1,100)
local am=math.clamp(math.floor(tonumber(ai.maxCallsPerRemote)or 2),0,20)
local an=ai.summaryOnly==true

local ao={}
for ap,aq in{"Outgoing","Incoming"}do
if aj~="Both"and aj~=aq then continue end
for ar,as in ah.Logs[aq]do
if ak~=""and not string.find(string.lower(as.Name),ak,1,true)then continue end
table.insert(ao,as)
end
end
table.sort(ao,function(ap,aq)
if ap.TotalCalls~=aq.TotalCalls then return ap.TotalCalls>aq.TotalCalls end
return ap.Name<aq.Name
end)

local ap={}
for aq=1,math.min(al,#ao)do
local ar=ao[aq]
local as={
RemoteName=ar.Name,
RemoteClass=ar.ClassName,
Path=ah:PathOf(ar.Instance),
Direction=ar.Direction,
Method=ar.Method,
TotalCalls=ar.TotalCalls,
Blocked=ah.BlockRules[ar.Direction][ar.Name]==true,
Ignored=ah.IgnoreRules[ar.Direction][ar.Name]==true,
}
if not an and am>0 then
local at={}
for au,b in ah:RecentCalls(ar,am)do
local c={}
for d=1,b.Arguments.n or#b.Arguments do
c[d]=b.Arguments[d]
end
table.insert(at,{
Number=b.Number,
Arguments=c,
ArgumentCount=b.Arguments.n,
Script=b.Script and(ah:PathOf(b.Script)or ah:SafeIndex(b.Script,"Name"))or nil,
IsExecutor=b.IsExecutor,
Blocked=b.Blocked,
SecondsAgo=math.floor((ah.Clock()-b.Time)*10)/10,
Replay=ah:ReplayFor(ar,b),
})
end
as.RecentCalls=at
end
table.insert(ap,as)
end
return{count=#ap,totalMatching=#ao,results=ap}
end



function aa.Get(ah)
local ai=ah.Environment
local aj=ai.MCP_RemoteSpy
if type(aj)=="table"and type(aj.List)=="function"then


if getmetatable(aj)~=aa then
setmetatable(aj,aa)
end
return aj
end
local ak=aa.new{
Lookup=ah.Compatibility.Lookup,
Game=game,
InstanceNew=Instance.new,
LuaEncode=ah.LuaEncode,
}
ak:Start()
ai.MCP_RemoteSpy=ak
return ak
end

return aa end function a.s():typeof(__modImpl())local aa=a.cache.s if not aa then aa={c=__modImpl()}a.cache.s=aa end return aa.c end end do local function __modImpl()

local aa=a.s()

return function(ab,ac)
ac:BindToType("ensure-remote-spy",function()
local ad=type(ab.Environment.MCP_RemoteSpy)=="table"
local ae=aa.Get(ab)
local af=ae:Status()
af.status=ad and"already_running"or"started"
return af
end)

ac:BindToType("get-remote-spy-logs",function(ad)
return aa.Get(ab):List{
direction=ad.direction,
nameFilter=ad.remoteNameFilter or ad.nameFilter,
limit=ad.limit,
maxCallsPerRemote=ad.maxCallsPerRemote,
summaryOnly=ad.summaryOnly,
}
end)
end end function a.t():typeof(__modImpl())local aa=a.cache.t if not aa then aa={c=__modImpl()}a.cache.t=aa end return aa.c end end do local function __modImpl()

local aa=a.s()

return function(ab,ac)
local function SetRule(ad,ae,af)
local ag=aa.Get(ab)
local ah,ai=ag:SetRule(ad,ae.direction,ae.remoteName,af)
local aj=if ad=="block"
then(af and"Blocked"or"Unblocked")
else(af and"Ignoring"or"Unignored")
local ak={
status="success",
message=string.format("%s %s remote %q. Matches %d logged remote(s); the rule also applies to remotes that have not fired yet.",
aj,ae.direction,ae.remoteName,ah),
matchedRemotes=ah,
}
if ad=="block"and ae.direction=="Outgoing"and ag.OutgoingMode=="unavailable"then
ak.warning="Outgoing calls cannot be intercepted on this executor, so this block has no effect."
elseif ad=="block"and ae.direction=="Incoming"and not ai then
ak.warning="Blocking incoming events needs getconnections, which this executor lacks. Events are still logged."
end
return ak
end

ac:BindToType("clear-remote-spy-logs",function()
aa.Get(ab):Clear()
return{status="cleared",message="All remote spy logs have been cleared. Block and ignore rules are kept."}
end)

ac:BindToType("block-remote",function(ad)
return SetRule("block",ad,ad.shouldBlock~=false)
end)

ac:BindToType("ignore-remote",function(ad)
return SetRule("ignore",ad,ad.shouldIgnore~=false)
end)

ac:BindToType("remote-spy",function(ad)
local ae=aa.Get(ab)
local af=ad.operation

if af=="status"then
return ae:Status()
elseif af=="list"then
return ae:List(ad)
elseif af=="clear"then
ae:Clear()
return{status="cleared",message="All remote spy logs have been cleared. Block and ignore rules are kept."}
elseif af=="block"or af=="unblock"then
return SetRule("block",ad,af=="block")
elseif af=="ignore"or af=="unignore"then
return SetRule("ignore",ad,af=="ignore")
elseif af=="configure"then
if ad.enabled~=nil then ae.Enabled=ad.enabled==true end
if ad.includeBindables~=nil then ae.IncludeBindables=ad.includeBindables==true end
if ad.includeExecutorCalls~=nil then ae.IncludeExecutorCalls=ad.includeExecutorCalls==true end
return ae:Status()
end

error("Invalid remote-spy operation: "..tostring(af))
end)
end end function a.u():typeof(__modImpl())local aa=a.cache.u if not aa then aa={c=__modImpl()}a.cache.u=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.VirtualInputManager

ab:BindToType("type-text-box",function(ad)
local ae=ad.path
local af=ad.string or ad.text
local ag=ad.enter
local ah=ad.useKeyPress

local ai
if typeof(ae)=="string"then
ai=loadstring("return "..ae)()
else
ai=ae
end

assert(typeof(ai)=="Instance","Path did not resolve to a valid Instance.")
assert(ai:IsA"TextBox","Resolved Instance is not a TextBox.")

ai:CaptureFocus()
task.wait(0.05)

if ah then
assert(ac or type(keypress)=="function","This executor cannot simulate text input; use useKeyPress=false to set Text directly.")
local aj=pcall(function()
for aj=1,#af do
ac:SendTextInput(af:sub(aj,aj),nil,game)
task.wait(0.01)
end
end)

if not aj and type(keypress)=="function"then
for ak=1,#af do
local al=af:sub(ak,ak):upper()
local am=al:byte()
if am then
keypress(am)
task.wait(0.01)
if type(keyrelease)=="function"then
keyrelease(am)
end
end
end
end
else
ai.Text=af
end

if ag then
if ah then
if type(keypress)=="function"then
keypress(0x0D)
task.wait(0.01)
if type(keyrelease)=="function"then
keyrelease(0x0D)
end
else
pcall(function()
ac:SendKeyEvent(true,Enum.KeyCode.Return,false,game)
task.wait(0.01)
ac:SendKeyEvent(false,Enum.KeyCode.Return,false,game)
end)
end
end
ai:ReleaseFocus(true)
else
ai:ReleaseFocus(false)
end

return{
status="success",
message="Successfully typed into TextBox."
}
end)

ab:BindToType("click-button",function(ad)
local ae=ad.path
local af=ad.Action or ad.action

local ag
if typeof(ae)=="string"then
ag=loadstring("return "..ae)()
else
ag=ae
end

assert(typeof(ag)=="Instance","Path did not resolve to a valid Instance.")
assert(ag:IsA"GuiButton","Resolved Instance is not a GuiButton (e.g., TextButton or ImageButton).")

local ah={"Activated","MouseButton1Down","MouseButton2Down","MouseButton1Click","MouseButton2Click"}

if af then assert(table.find(ah,af),"Invalid action provided. Valid actions are: "..table.concat(ah,", "))end
if typeof(firesignal)~="function"then
assert(ac,"This executor supports neither firesignal nor VirtualInputManager; button clicking is unavailable.")
assert(af==nil or af=="Activated"or af=="MouseButton1Click"or af=="MouseButton2Click","Exact down-only signals require firesignal; select a click action for virtual mouse input.")
assert(ag.Visible and ag.AbsoluteSize.X>0 and ag.AbsoluteSize.Y>0,"Virtual mouse clicking needs a visible button with a nonzero size.")
local ai=ag.AbsolutePosition+ag.AbsoluteSize/2

local aj=aa.GuiService or game:GetService"GuiService"
local ak=aj:GetGuiInset()
local al,am=ai.X+ak.X,ai.Y+ak.Y
local an=af=="MouseButton2Click"and 1 or 0
ac:SendMouseMoveEvent(al,am,game)
task.wait()
ac:SendMouseButtonEvent(al,am,an,true,game,0)
task.wait(0.05)
local ao,ap=pcall(function()
ac:SendMouseButtonEvent(al,am,an,false,game,0)
end)
assert(ao,"Virtual mouse release failed: "..tostring(ap))
return{status="success",method="virtual-input",message="Sent a mouse click; the button must be unobstructed and on screen."}
end

if af then
firesignal(ag[af])
else
local ai=0
for aj,ak in pairs(ah)do
local al=pcall(function()firesignal(ag[ak])end)
if al then ai+=1 end
end
assert(ai>0,"The executor's firesignal function failed for every button signal.")
end

return{
status="success",
message="Successfully fired click signals on Button."
}
end)
end end function a.v():typeof(__modImpl())local aa=a.cache.v if not aa then aa={c=__modImpl()}a.cache.v=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.Environment or(type(getgenv)=="function"and getgenv())or _G
local ad=aa.Compatibility
local ae=if ad and type(ad.Lookup)=="function"
then ad.Lookup
else function(ae)
return ac[ae]or _G[ae]
end

ac.__mcp_hr_state=ac.__mcp_hr_state or{}

ab:BindToType("hot-reload",function(af)
local ag=af.source or""
local ah=af.label or"live"
local ai=af.stateKey or ah


ac.__mcp_hr_state[ai]=ac.__mcp_hr_state[ai]or{}
ac.STATE=ac.__mcp_hr_state[ai]

local aj=ae"loadstring"
if type(aj)~="function"then
return{status="compile-error",error="loadstring is unavailable on this executor"}
end


local function pushHotReloadEvent(ak)
if type(ab.PushEvent)=="function"then
pcall(ab.PushEvent,ab,"hot-reload-applied",ak)
end
end

local ak,al=aj(ag,"@"..ah)
if not ak then
pushHotReloadEvent{label=ah,ok=false,error=al}
return{status="compile-error",error=al}
end

local am,an=pcall(ak)
pushHotReloadEvent{
label=ah,
ok=am,
error=am and nil or tostring(an),
stateKey=ai,
}

if not am then
return{status="runtime-error",error=tostring(an)}
end
return{status="applied",label=ah}
end)
end end function a.w():typeof(__modImpl())local aa=a.cache.w if not aa then aa={c=__modImpl()}a.cache.w=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.Compatibility
local ad=aa.Environment or(type(getgenv)=="function"and getgenv())or _G
local ae=if ac and type(ac.Lookup)=="function"
then ac.Lookup
else function(ae)
return ad[ae]or _G[ae]
end

local function httpGet(af)
if ac and type(ac.HttpGet)=="function"then
return ac.HttpGet(af)
end
return game:HttpGet(af)
end

local function setThreadIdentity(af)
if ac and type(ac.SetThreadIdentity)=="function"then
return ac.SetThreadIdentity(af)
end
return false
end

ab:BindToType("ensure-hydroxide",function(af)
if ad.oh then
return{status="already_loaded"}
end
local ag=ae"loadstring"
if type(ag)~="function"then
return{status="error",error="loadstring is unavailable on this executor"}
end

local ah=af.url or"https://gitlab.com/DexCodeSX/MC-Hydroxide/-/raw/release/hydroxide.lua"
local ai,aj=pcall(function()
local ai=httpGet(ah)
local aj,ak=ag(ai,"hydroxide")
assert(aj,ak)
aj()
end)
if not ai then
return{status="error",error=tostring(aj)}
end

local ak=os.clock()+5
while not ad.oh and os.clock()<ak do
task.wait(0.05)
end
return{status=ad.oh and"loaded"or"no-oh-global",url=ah}
end)

ab:BindToType("hydroxide-scan-upvalues",function(af)
if not ad.oh then
return{status="not-loaded"}
end
local ag=ae"getgc"
local ah=ae"getupvalues"
local ai=ae"checkclosure"or ae"isexecutorclosure"
if type(ag)~="function"or type(ah)~="function"then
return{status="unsupported",error="getgc/getupvalues unavailable on this executor"}
end

local aj=(af.query or""):lower()
local ak=tonumber(af.limit)or 25
local al={}
for am,an in ag()do
if typeof(an)=="function"and(type(ai)~="function"or not ai(an))then
local ao,ap=pcall(ah,an)
if ao and ap then
for aq,ar in pairs(ap)do
local as=typeof(ar)
local at=as=="string"and ar or tostring(ar)
if aj==""or at:lower():find(aj,1,true)or as:lower():find(aj,1,true)then
local au=(debug and debug.getinfo and debug.getinfo(an))or{}
table.insert(al,{
index=aq,
type=as,
value=at:sub(1,120),
source=au.source,
line=au.currentline,
name=au.name,
})
if#al>=ak then break end
end
end
end
end
if#al>=ak then break end
end
return{count=#al,results=al}
end)

ab:BindToType("hydroxide-scan-constants",function(af)
if not ad.oh then
return{status="not-loaded"}
end
local ag=ae"getgc"
local ah=ae"getconstants"
local ai=ae"checkclosure"or ae"isexecutorclosure"
if type(ag)~="function"or type(ah)~="function"then
return{status="unsupported",error="getgc/getconstants unavailable on this executor"}
end

local aj=(af.query or""):lower()
local ak=tonumber(af.limit)or 25
local al={}
for am,an in ag()do
if typeof(an)=="function"and(type(ai)~="function"or not ai(an))then
local ao,ap=pcall(ah,an)
if ao and ap then
for aq,ar in pairs(ap)do
local as=typeof(ar)
local at=tostring(ar)
if aj==""or at:lower():find(aj,1,true)then
local au=(debug and debug.getinfo and debug.getinfo(an))or{}
table.insert(al,{
index=aq,
type=as,
value=at:sub(1,120),
source=au.source,
line=au.currentline,
})
if#al>=ak then break end
end
end
end
end
if#al>=ak then break end
end
return{count=#al,results=al}
end)

ab:BindToType("hydroxide-list-modules",function(af)
local ag=ae"getloadedmodules"
if type(ag)~="function"then
return{status="unsupported",error="getloadedmodules unavailable on this executor"}
end

local ah=(af.query or""):lower()
local ai=tonumber(af.limit)or 50
local aj={}
for ak,al in ag()do
local am=al:GetFullName()
if ah==""or am:lower():find(ah,1,true)then
table.insert(aj,{path=am,name=al.Name,debugId=al:GetDebugId()})
if#aj>=ai then break end
end
end
return{count=#aj,results=aj}
end)

if not ad.__mcpClosureSpies then
ad.__mcpClosureSpies={}
end

ab:BindToType("hydroxide-spy-closure",function(af)
local ag=af.action or"list"
local ah=ad.__mcpClosureSpies
if ag=="list"then
local ai={}
for aj,ak in pairs(ah)do
table.insert(ai,{id=aj,calls=ak.calls,hooked=ak.hooked})
end
return{count=#ai,results=ai}
end


local ai=af.spyId
if ag=="stop"and ai then
local aj=ah[ai]
local ak=ae"restorefunction"
if aj and aj.original and type(ak)=="function"then
pcall(ak,aj.fn)
end
ah[ai]=nil
return{status="stopped",id=ai}
end

if ag=="logs"and ai then
local aj=ah[ai]
if not aj then
return{status="not-found"}
end
return{count=#aj.log,results=aj.log}
end

if ag=="start"then
local aj=af.getter
if not aj then
return{status="missing-getter"}
end

local ak=ae"loadstring"
local al=ae"hookfunction"
local am=ae"newcclosure"
local an=ae"checkcaller"
if
type(ak)~="function"
or type(al)~="function"
or type(am)~="function"
or type(an)~="function"
then
return{
status="unsupported",
error="hookfunction/newcclosure/checkcaller/loadstring required for closure spying",
}
end

local ao={
[print]="print",
[warn]="warn",
[error]="error",
[pcall]="pcall",
[xpcall]="xpcall",
[tostring]="tostring",
[tonumber]="tonumber",
[type]="type",
[typeof]="typeof",
[require]="require",
[task.wait]="task.wait",
[task.spawn]="task.spawn",
[task.defer]="task.defer",
}

setThreadIdentity(8)
local ap,aq=ak("return "..aj,"spy-getter")
if not ap then
return{status="compile-error",error=aq}
end

local ar,as=pcall(ap)
if not ar or typeof(as)~="function"then
return{status="bad-target",error=tostring(as)}
end

if ao[as]then
return{
status="blocked",
reason="refusing to hook hot global '"..ao[as].."', would deadlock the connector",
}
end

local at=tostring(as):gsub("function: ","")
if ah[at]then
return{status="already-hooked",id=at}
end

local au={fn=as,calls=0,log={},hooked=true}
local b=50
au.original=al(as,am(function(...)
au.calls=au.calls+1
if#au.log<b and not an()then
local c={...}
local d={}
for e,f in ipairs(c)do
d[e]=tostring(f):sub(1,80)
end
table.insert(au.log,{t=os.clock(),args=d})
end
return au.original(...)
end))
ah[at]=au
return{status="hooked",id=at}
end

return{status="unknown-action",action=ag}
end)
end end function a.x():typeof(__modImpl())local aa=a.cache.x if not aa then aa={c=__modImpl()}a.cache.x=aa end return aa.c end end do local function __modImpl()

return function(aa,ab)
local ac=aa.Compatibility
local ad=aa.Environment or(type(getgenv)=="function"and getgenv())or _G
local ae=if ac and type(ac.Lookup)=="function"
then ac.Lookup
else function(ae)
return ad[ae]or _G[ae]
end

local function httpGet(af)
if ac and type(ac.HttpGet)=="function"then
return ac.HttpGet(af)
end
return game:HttpGet(af)
end

ab:BindToType("ensure-scanX",function(af)
if ad.scanX then
return{status="already_loaded",version=ad.scanX.version}
end
local ag=ae"loadstring"
if type(ag)~="function"then
return{status="error",error="loadstring is unavailable on this executor"}
end

local ah=af.url or"https://gitlab.com/DexCodeSX/scanX/-/raw/main/scanX.lua"

ad.scanX_headless=true
local ai,aj=pcall(function()
local ai=httpGet(ah)
local aj,ak=ag(ai,"scanX")
assert(aj,ak)
aj()
end)
if not ai then
return{status="error",error=tostring(aj)}
end

local ak=os.clock()+6
while not ad.scanX and os.clock()<ak do
task.wait(0.05)
end
if not ad.scanX then
return{status="no-global",url=ah}
end
return{status="loaded",version=ad.scanX.version,url=ah}
end)

ab:BindToType("scanX-memory",function(af)
if not ad.scanX then
return{status="not-loaded"}
end
local ag=ad.scanX
local ah=tonumber(af.limit)or 50
pcall(ag.scanMemory)
local ai,aj=pcall(ag.searchMemory,af.query or"",af.regex==true)
if not ai then
return{status="error",error=tostring(aj)}
end
local ak={}
for al,am in ipairs(aj)do
ak[al]=am
if al>=ah then break end
end
return{count=#ak,results=ak}
end)

ab:BindToType("scanX-remotes",function(af)
if not ad.scanX then
return{status="not-loaded"}
end
local ag=ad.scanX
local ah=tonumber(af.limit)or 50
pcall(ag.scanRemotes)
local ai,aj=pcall(ag.searchRemotes,af.query or"",af.regex==true)
if not ai then
return{status="error",error=tostring(aj)}
end
local ak={}
for al,am in ipairs(aj)do
ak[al]=am
if al>=ah then break end
end
return{count=#ak,results=ak}
end)

ab:BindToType("scanX-scripts",function(af)
if not ad.scanX then
return{status="not-loaded"}
end
local ag=ad.scanX
local ah=tonumber(af.limit)or 50
pcall(ag.scanScripts)
local ai,aj=pcall(ag.searchScripts,af.query or"",af.regex==true)
if not ai then
return{status="error",error=tostring(aj)}
end
local ak={}
for al,am in ipairs(aj)do
ak[al]=am
if al>=ah then break end
end
return{count=#ak,results=ak}
end)

ab:BindToType("scanX-callers",function(af)
if not ad.scanX then
return{status="not-loaded"}
end
local ag=ad.scanX
local ah=af.name or""
if ah==""then
return{status="missing-name"}
end
pcall(ag.scanScripts)
local ai,aj=pcall(ag.findCallers,ah)
if not ai then
return{status="error",error=tostring(aj)}
end
local ak=tonumber(af.limit)or 60
local al={}
for am,an in ipairs(aj)do
al[am]=an
if am>=ak then break end
end
return{count=#al,results=al}
end)
end end function a.y():typeof(__modImpl())local aa=a.cache.y if not aa then aa={c=__modImpl()}a.cache.y=aa end return aa.c end end do local function __modImpl()

return function(aa)
local ab=aa.CreateBridge
local ac=aa.Environment
local ad=aa.WaitForBridgeClientId
local ae=aa.ScriptMappingPipeline
local af=aa.StartUploadQueue
local ag=aa.PublishScriptMappingStatus
local ah=aa.ResetScriptMappingState
local ai=aa.StartScriptMapping
local aj=aa.StartFailedScriptResync
local ak=aa.ResumeDeferredScriptMappings
local al=aa.IsCurrentConnector or function()return true end



local am
local function Report(an,ao)
if ao==am then return end
am=ao
local ap=if an=="warn"and type(warn)=="function"then warn else print
ap("[roblox-mcp] "..ao)
end

Report("print","connector loaded, connecting to "..tostring(ac.BridgeURL))

while al()do
local an,ao=pcall(ab)

if not al()then
if an then ao:Destroy()end
break
end

if not an then
Report("warn","cannot connect: "..tostring(ao).." (retrying)")
task.wait(3)
continue
end

local function ActivateMappingForClient(ap)
Report("print","connected to "..tostring(ac.BridgeURL)
.." via "..(if ao.WebSocket then"WebSocket"else"HTTP polling")
.." as "..tostring(ap))
ae.bridge=ao
af()

if ae.clientId~=ap then
ah(ap)
end


if ac.EnableScriptMapping~=false or ac.MCP_ScriptMappingStarted==true then
ai(ap)
aj()
ak()
ag()
else
ae.clientId=ap
ae.disabled=true
ae.stateVersion+=1
ag()
end

if type(aa.StartPlaceSnapshot)=="function"then
aa.StartPlaceSnapshot(ap)
end
end

local ap
local aq=ad(ao)
if aq then
ap=aq
ActivateMappingForClient(aq)
end

local ar={a.p()
,a.q()
,a.r()
,a.t()
,a.u()
,a.v()
,a.w()
,a.x()
,a.y()
,
}
for as,at in ar do
at(aa,ao)
end

if not aq then
Report("warn","connected, but the server never confirmed registration (will activate when registered)")
end


while ao.Connected and al()do
if ao.ClientId and ao.ClientId~=ap then
ap=ao.ClientId
ActivateMappingForClient(ao.ClientId)
end
task.wait(0.25)
end
local as=ao.Replaced==true
if as then
Report("warn","another connector took over this session, stopping this one")
elseif al()then
Report("warn","disconnected: "..tostring(ao.DisconnectReason or"unknown reason")..", reconnecting")
end
ao:Destroy()

if ae.bridge==ao then
ae.bridge=nil
end
if as then
return
end
task.wait(1)
end

print"[roblox-mcp] previous connector stopped, a newer one took over"
end end function a.z():typeof(__modImpl())local aa=a.cache.z if not aa then aa={c=__modImpl()}a.cache.z=aa end return aa.c end end end




local aa=a.a().new()
local ab=aa.Environment



local ac=(tonumber(ab.MCP_Generation)or 0)+1
ab.MCP_Generation=ac
if ab.MCP_Loaded==true then
print"[roblox-mcp] replacing the connector already running in this session"
end
local function IsCurrentConnector()
return ab.MCP_Generation==ac
end

assert(type(loadstring)=="function","This executor needs loadstring to run the MCP connector.")
assert(aa.Info.available.request,"This executor needs an HTTP request function to connect to MCP.")




local ad=...
if type(ad)=="string"then
ad={BridgeURL=ad}
end
do
local ae={}
if type(ad)=="table"then table.insert(ae,ad)end
table.insert(ae,ab)
for af,ag in{
function()return _G end,
function()return shared end,
function()return getfenv(0)end,
}do
local ah,ai=pcall(ag)
if ah and type(ai)=="table"then table.insert(ae,ai)end
end
for af,ag in{
"BridgeURL","bridgeurl","DisableWebSocket","EnableScriptMapping","MCP_ScriptMappingStarted",
"MCP_ScriptMappingWorkers","MCP_FailedScriptResyncInterval","MCP_FailedScriptResyncBatchSize",
}do
for ah,ai in ae do
local aj,ak=pcall(function()return ai[ag]end)
if aj and ak~=nil then
ab[ag]=ak
break
end
end
end
end

local ae=ab.BridgeURL or ab.bridgeurl or"localhost:16384"
ab.BridgeURL=ae
ab.bridgeurl=ae


if not game:IsLoaded()then
game.Loaded:Wait()
end


local af=aa.CloneReference
local function OptionalService(ag)
local ah,ai=pcall(function()return af(game:GetService(ag))end)
return ah and ai or nil
end

local ag=OptionalService"RobloxReplicatedStorage"
local ah,ai=pcall(function()return af(Instance.new"VirtualInputManager")end)
if not ah then ai=nil end
local aj:MarketplaceService=af(game:GetService"MarketplaceService")
local ak=OptionalService"CoreGui"
local al=OptionalService"CorePackages"
local am=OptionalService"ScriptContext"
local an:HttpService=af(game:GetService"HttpService")
local ao:LogService=af(game:GetService"LogService")
local ap:Players=af(game:GetService"Players")



local aq
do




local ar='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


aq=base64encode or function(as)
return((as:gsub('.',function(at)
local au,b='',at:byte()
for c=8,1,-1 do au=au..(b%2^c-b%2^(c-1)>0 and'1'or'0')end
return au
end)..'0000'):gsub('%d%d%d?%d?%d?%d?',function(at)
if(#at<6)then return''end
local au=0
for b=1,6 do au=au+(at:sub(b,b)=='1'and 2^(6-b)or 0)end
return ar:sub(au+1,au+1)
end)..({'','==','='})[#as%3+1])
end
end



local ar=type(getscripthash)=="function"and getscripthash or nil
local as=type(decompile)=="function"and decompile or nil

local at=a.b()




local au=8
local b=60
local c=500

local function SanitizeForOutput(d,e,f)
e=e or 0
local g=typeof(d)

if g=="Instance"then
local h,i=pcall(function()return d:GetFullName()end)
return h and i or tostring(d)
elseif g=="string"then
if#d>c then
return string.sub(d,1,c)
.."…(+"..(#d-c).." chars omitted)"
end
return d
elseif g=="number"or g=="boolean"or g=="nil"then
return d
elseif g~="table"then

return tostring(d)
end

if e>=au then
return"<table: max depth reached>"
end

f=f or{}
if f[d]then
return"<cyclic table>"
end
f[d]=true

local h={}
local i=0
local j=0
for k,l in pairs(d)do
if i>=b then
j+=1
continue
end
i+=1
local m=k
if typeof(k)~="string"and typeof(k)~="number"then
m=tostring(k)
end
h[m]=SanitizeForOutput(l,e+1,f)
end
if j>0 then
h.__omitted=j.." more entries omitted"
end

f[d]=nil
return h
end



local function StripDecompilerBanner(d)
if typeof(d)~="string"then return d end
return(string.gsub(d,"^%s*%-%-[^\n]*[Dd]ecompiled[^\n]*\n","",1))
end

local d=aa.GetNilInstances


local e=aa.ConnectWebSocket~=nil and ab.DisableWebSocket~=true


local function GenerateSessionGuid()
local f,g=pcall(function()
return an:GenerateGUID(false)
end)
if f and type(g)=="string"and g~=""then
return g
end
return tostring(os.clock()).."-"..tostring(math.random(1,1000000000))
end

local function GetClientIdentityKey()
local f=ap.LocalPlayer
return table.concat({
tostring(game.PlaceId or 0),
tostring(game.JobId or""),
tostring(f and f.UserId or 0),
},":")
end

local function GetStableClientSessionId()
local f=GetClientIdentityKey()
if type(ab.MCP_ClientSessionId)~="string"or ab.MCP_ClientIdentityKey~=f then
ab.MCP_ClientSessionId=GenerateSessionGuid()
ab.MCP_ClientIdentityKey=f
end
return ab.MCP_ClientSessionId
end

local f={}
local function GetCachedProductInfo(g)
local h=tonumber(g)or 0
if h<=0 then
return nil
end
local i=f[h]
if type(i)=="table"then
return i
end
local j,k=pcall(function()
return aj:GetProductInfo(h)
end)
if j and type(k)=="table"then
f[h]=k
return k
end
return nil
end

local function GetPlaceMetadata()
local g=tonumber(game.PlaceId)or 0
local h=GetCachedProductInfo(g)
return{
gameId=tonumber(game.GameId)or 0,
placeId=g,
placeVersion=tonumber(game.PlaceVersion)or 0,
placeName=(h and type(h.Name)=="string"and h.Name~="")
and h.Name
or"Unknown",
jobId=tostring(game.JobId or""),
}
end

local function GetRegistrationInfo()
local g=ap.LocalPlayer
local h=GetPlaceMetadata()
return{
type="register",
username=g and g.Name or"Unknown",
userId=g and g.UserId or 0,
placeId=h.placeId,
jobId=h.jobId,
placeName=h.placeName,
sessionId=GetStableClientSessionId(),
}
end


local g=a.c(){
Request=aa.Request,
ConnectWebSocket=aa.ConnectWebSocket,
HttpService=an,
BridgeURL=ae,
WebSocketAvailable=e,
GetRegistrationInfo=GetRegistrationInfo,
SanitizeForOutput=SanitizeForOutput,
LuaEncode=at,
}
local h=g.CreateBridge


local i=a.d()
local j=a.e()
local k=a.f()
local l=a.g()
local m=a.h()
local n=j.new()
local o=math.max(
1,
math.min(math.floor(tonumber(ab.MCP_ScriptMappingWorkers)or 6),64)
)
local p=a.i().new(
n,
o
)
local q=math.max(
5,
math.min(tonumber(ab.MCP_FailedScriptResyncInterval)or 30,600)
)
local r=a.j().new(n,{
IntervalSeconds=q,
MaxDelaySeconds=math.max(q,300),
BatchSize=math.max(
1,
math.min(math.floor(tonumber(ab.MCP_FailedScriptResyncBatchSize)or 8),32)
),
IsCurrentConnector=IsCurrentConnector,
})
local s=a.k().new(
n,
r
)
local t=a.l(){
Request=aa.Request,
ScriptMappingPipeline=n,
HttpService=an,
BridgeURL=ae,
JobStatus=s,
GetPlaceMetadata=GetPlaceMetadata,
IsCurrentConnector=IsCurrentConnector,
}
local u=a.m(){
Request=aa.Request,
HttpService=an,
BridgeURL=ae,
MarketplaceService=aj,
RobloxReplicatedStorage=ag,
Compatibility=aa,
ScriptMappingPipeline=n,
CoreGui=ak,
CorePackages=al,
GetCachedProductInfo=GetCachedProductInfo,
IsCurrentConnector=IsCurrentConnector,
}
local v=a.n(){
Request=aa.Request,
ScriptMappingPipeline=n,
HttpService=an,
BridgeURL=ae,
StripDecompilerBanner=StripDecompilerBanner,
base64_encode=aq,
BuiltInDecompile=as,
GetScriptHash=ar,
DecompilerAttemptState=l,
PreparedScript=m,
Concurrency=p,
}
local w=a.o(){
ScriptMappingPipeline=n,
WorkerPool=i,
UploadSession=k,
GenerateSessionGuid=GenerateSessionGuid,
CoreGui=ak,
CorePackages=al,
ScriptContext=am,
getnilinstances=d,
WorkerCount=o,
Concurrency=p,
JobStatus=s,
FailedResync=r,
UploadClient=t,
DecompilerClient=v,
IsCurrentConnector=IsCurrentConnector,
}
local x=t.StartUploadQueue
local function PublishScriptMappingStatus()
s:Publish()
end
local y=w.StartScriptMapping
local z=w.StartFailedScriptResync
local A=w.ResetScriptMappingState
local B=w.ResumeDeferredScriptMappings
local C=w.GetScriptByDebugId
local D=w.QueueMappedScriptSource
local E=w.DecompileScriptSource

local function WaitForBridgeClientId(F)
local G=os.clock()+5
repeat
if F.ClientId then
return F.ClientId
end
if not F.Connected then
return nil
end
task.wait(0.05)
until os.clock()>G

return nil
end

ab.MCP_Loaded=true a.z()
{
Compatibility=aa,
Environment=ab,
CreateBridge=h,
WaitForBridgeClientId=WaitForBridgeClientId,
IsCurrentConnector=IsCurrentConnector,
ScriptMappingPipeline=n,
StartUploadQueue=x,
PublishScriptMappingStatus=PublishScriptMappingStatus,
ResetScriptMappingState=A,
StartScriptMapping=y,
StartFailedScriptResync=z,
StartPlaceSnapshot=u.Start,
ResumeDeferredScriptMappings=B,
GetScriptByDebugId=C,
DecompileScriptSource=E,
QueueMappedScriptSource=D,
LogService=ao,
MarketplaceService=aj,
RobloxReplicatedStorage=ag,
VirtualInputManager=ai,
LuaEncode=at,
}