"""監控面板的取樣器：stdin 收到一行就回一行 JSON（full 或 procs），stdin 關閉即結束。
只讀程序名稱，不開啟任何程序。CPU 回傳累計時間與 0.3 秒內的使用率，之後由面板用兩次取樣相減。"""
import ctypes, json, re, shutil, subprocess, sys, time, winreg
from ctypes import wintypes
k32=ctypes.WinDLL('kernel32',use_last_error=True)

class Entry(ctypes.Structure):
    _fields_=[('size',wintypes.DWORD),('usage',wintypes.DWORD),('pid',wintypes.DWORD),('heap',ctypes.c_size_t),
        ('module',wintypes.DWORD),('threads',wintypes.DWORD),('parent',wintypes.DWORD),('priority',wintypes.LONG),
        ('flags',wintypes.DWORD),('exe',wintypes.WCHAR*260)]
class Memory(ctypes.Structure):
    _fields_=[('length',wintypes.DWORD),('load',wintypes.DWORD)]+[(n,ctypes.c_ulonglong) for n in
        ('total','free','pageTotal','pageFree','virtualTotal','virtualFree','extended')]

def names():
    k32.CreateToolhelp32Snapshot.restype=wintypes.HANDLE
    handle=wintypes.HANDLE(k32.CreateToolhelp32Snapshot(2,0))
    entry=Entry();entry.size=ctypes.sizeof(entry)
    try:
        more=k32.Process32FirstW(handle,ctypes.byref(entry))
        while more:
            yield entry.exe.lower()
            more=k32.Process32NextW(handle,ctypes.byref(entry))
    finally:k32.CloseHandle(handle)

def is_mmd(name):
    return 'mikumikudance' in name or name=='mmd.exe'

def cpu():
    idle,kernel,user=(wintypes.FILETIME() for _ in range(3))
    if not k32.GetSystemTimes(*map(ctypes.byref,(idle,kernel,user))):return None
    ticks=lambda t:(t.dwHighDateTime<<32)+t.dwLowDateTime
    return [ticks(idle),ticks(kernel)+ticks(user)]

def memory():
    state=Memory();state.length=ctypes.sizeof(state)
    if not k32.GlobalMemoryStatusEx(ctypes.byref(state)):return None
    return [state.total-state.free,state.total]

def gpu():
    exe=shutil.which('nvidia-smi')
    if not exe:return None
    try:
        out=subprocess.run([exe,'--query-gpu=utilization.gpu,memory.used,memory.total','--format=csv,noheader,nounits'],
            capture_output=True,text=True,timeout=4,creationflags=subprocess.CREATE_NO_WINDOW).stdout
        return [float(v) for v in out.splitlines()[0].split(',')]
    except (OSError,subprocess.SubprocessError,ValueError,IndexError):return None

def clean(name):
    return re.sub(r'\s+',' ',re.sub(r'\((?:R|TM|C)\)|\bCPU\b|@.*$|\b\d+-Core Processor\b|\bwith Radeon.*$','',name or '',flags=re.I)).strip()

def cpu_name():
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,r'HARDWARE\DESCRIPTION\System\CentralProcessor\0') as key:
            return clean(winreg.QueryValueEx(key,'ProcessorNameString')[0])
    except OSError:return ''

class Guid(ctypes.Structure):
    _fields_=[('a',wintypes.DWORD),('b',wintypes.WORD),('c',wintypes.WORD),('d',ctypes.c_ubyte*8)]
class Adapter(ctypes.Structure):
    _fields_=[('name',wintypes.WCHAR*128),('vendor',wintypes.UINT),('device',wintypes.UINT),('subsys',wintypes.UINT),('revision',wintypes.UINT),
        ('dedicated',ctypes.c_size_t),('system',ctypes.c_size_t),('shared',ctypes.c_size_t),('low',wintypes.DWORD),('high',wintypes.LONG),('flags',wintypes.UINT)]

def adapters():
    """向 DXGI 問實體顯示卡：名稱、專用記憶體與這次開機的編號。"""
    found=[]
    try:
        # IDXGIFactory1；COM 方法依虛擬表位置呼叫：2=Release、10=GetDesc1、12=EnumAdapters1。
        iid=Guid(0x770aae78,0xf26f,0x4dba,(ctypes.c_ubyte*8)(0xa8,0x29,0x25,0x3c,0x83,0xd1,0xb3,0x87))
        factory=ctypes.c_void_p()
        if ctypes.WinDLL('dxgi').CreateDXGIFactory1(ctypes.byref(iid),ctypes.byref(factory)) or not factory:return []
        def method(obj,index,*types):
            table=ctypes.cast(obj,ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
            return ctypes.WINFUNCTYPE(ctypes.c_long,ctypes.c_void_p,*types)(table[index])
        for i in range(16):
            item=ctypes.c_void_p()
            if method(factory,12,wintypes.UINT,ctypes.c_void_p)(factory,i,ctypes.byref(item)):break
            desc=Adapter()
            # flags 2 是軟體模擬的顯示卡。
            if not method(item,10,ctypes.c_void_p)(item,ctypes.byref(desc)) and not desc.flags&2:
                found.append(dict(name=clean(desc.name),vendor=desc.vendor,dedicated=desc.dedicated,shared=desc.shared,luid=f'luid_0x{desc.high&0xffffffff:08x}_0x{desc.low:08x}'))
            method(item,2)(item)
        method(factory,2)(factory)
    except (OSError,ValueError,AttributeError):pass
    return list({a['luid']:a for a in found}.values())

class Value(ctypes.Structure):
    _fields_=[('status',wintypes.DWORD),('value',ctypes.c_double)]
class Item(ctypes.Structure):
    _fields_=[('name',wintypes.LPWSTR),('value',Value)]
class Counters:
    """Windows 效能計數器；和工作管理員相同來源。"""
    paths=dict(engine=r'\GPU Engine(*)\Utilization Percentage',dedicated=r'\GPU Adapter Memory(*)\Dedicated Usage',shared=r'\GPU Adapter Memory(*)\Shared Usage')
    def __init__(self):
        self.dll=ctypes.WinDLL('pdh');self.query=ctypes.c_void_p();self.items={}
        if self.dll.PdhOpenQueryW(None,ctypes.c_size_t(0),ctypes.byref(self.query)):raise OSError
        for key,path in self.paths.items():
            handle=ctypes.c_void_p()
            if not self.dll.PdhAddEnglishCounterW(self.query,path,ctypes.c_size_t(0),ctypes.byref(handle)):self.items[key]=handle
    def collect(self):self.dll.PdhCollectQueryData(self.query)
    def read(self,key):
        if key not in self.items:return []
        size,count=wintypes.DWORD(0),wintypes.DWORD(0)
        args=(self.items[key],0x200,ctypes.byref(size),ctypes.byref(count))
        self.dll.PdhGetFormattedCounterArrayW(*args,None)
        if not size.value:return []
        buffer=ctypes.create_string_buffer(size.value)
        if self.dll.PdhGetFormattedCounterArrayW(*args,buffer):return []
        return [(x.name.lower(),x.value.value) for x in ctypes.cast(buffer,ctypes.POINTER(Item))[:count.value] if x.value.status in (0,1)]
    def close(self):self.dll.PdhCloseQuery(self.query)

def busiest(rows,luid):
    """同一個引擎加總所有程序，取最忙的引擎。"""
    engines={}
    for name,value in rows:
        if luid in name:
            engine=name[name.index(luid):];engines[engine]=engines.get(engine,0)+value
    return min(100,max(engines.values())) if engines else None

def graphics(cards,counters,nvidia):
    """回傳（獨顯名稱, 獨顯數據, 內顯）。"""
    small=[c for c in cards if c['vendor']!=0x10de and c['dedicated']<=1<<30]
    big=[c for c in cards if c not in small]
    main=next((c for c in big if c['vendor']==0x10de),big[0] if big else None) if nvidia else max(big,key=lambda c:c['dedicated'],default=None)
    engine=counters.read('engine') if counters else []
    total=lambda key,card:sum(v for n,v in (counters.read(key) if counters else []) if card['luid'] in n)
    data=nvidia
    if not data and main and busiest(engine,main['luid']) is not None:
        data=[busiest(engine,main['luid']),total('dedicated',main)/1048576,main['dedicated']/1048576]
    inner=None
    if small:inner=dict(name=small[0]['name'],load=busiest(engine,small[0]['luid']),used=total('shared',small[0])+total('dedicated',small[0]),limit=small[0]['shared']+small[0]['dedicated'])
    return main['name'] if main else '',data,inner

def sample(mode):
    out=dict(mmd=any(map(is_mmd,names())))
    if mode=='full':
        # 相隔 0.3 秒量兩次，第一次取樣就有 CPU 使用率。
        try:counters=Counters();counters.collect()
        except (OSError,AttributeError):counters=None
        first=cpu();time.sleep(.3);last=cpu()
        if counters:counters.collect()
        total=last[1]-first[1] if first and last else 0
        out.update(cpu=last,load=100*(1-(last[0]-first[0])/total) if total>0 else None,mem=memory(),cpuName=cpu_name())
        out['gpuName'],out['gpu'],out['igpu']=graphics(adapters(),counters,gpu())
        if counters:counters.close()
    return out

if __name__=='__main__':
    # 低於一般優先權，避免與算圖搶 CPU。
    k32.GetCurrentProcess.restype=wintypes.HANDLE
    k32.SetPriorityClass(wintypes.HANDLE(k32.GetCurrentProcess()),0x4000)
    for line in sys.stdin:print(json.dumps(sample(line.strip())),flush=True)
