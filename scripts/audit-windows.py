from pathlib import Path
import struct,json,sys
root=Path(sys.argv[1]).resolve()
def pe(file):
 data=file.read_bytes()
 if data[:2]!=b'MZ':return None
 pos=struct.unpack_from('<I',data,0x3c)[0]
 if data[pos:pos+4]!=b'PE\0\0':raise ValueError('Bad PE signature: '+str(file))
 machine,sections=struct.unpack_from('<HH',data,pos+4);optional=pos+24;size=struct.unpack_from('<H',data,pos+20)[0];magic=struct.unpack_from('<H',data,optional)[0]
 table=optional+size;maps=[]
 for i in range(sections):
  entry=table+40*i;vsize,va,rawsize,offset=struct.unpack_from('<IIII',data,entry+8);maps.append((va,max(vsize,rawsize),offset))
 def off(rva):
  for va,size,offset in maps:
   if va<=rva<va+size:return offset+rva-va
  raise ValueError('Unmapped PE RVA')
 imports=[];directory=optional+(112 if magic==0x20b else 96);rva,size=struct.unpack_from('<II',data,directory+8)
 if rva:
  cursor=off(rva)
  for i in range(500):
   entry=struct.unpack_from('<IIIII',data,cursor+i*20)
   if not any(entry):break
   start=off(entry[3]);end=data.index(b'\0',start);imports.append(data[start:end].decode('ascii').lower())
 return {'machine':hex(machine),'subsystem':struct.unpack_from('<H',data,optional+68)[0],'imports':imports}
# Avicap32 is a Windows system DLL documented by Microsoft (vfw.h).
known=set('avicap32.dll kernel32.dll user32.dll gdi32.dll advapi32.dll shell32.dll ole32.dll oleaut32.dll comdlg32.dll comctl32.dll shlwapi.dll version.dll ws2_32.dll winmm.dll winhttp.dll wininet.dll crypt32.dll bcrypt.dll bcryptprimitives.dll ncrypt.dll secur32.dll sspicli.dll userenv.dll psapi.dll setupapi.dll cfgmgr32.dll rpcrt4.dll ntdll.dll msvcrt.dll ucrtbase.dll powrprof.dll iphlpapi.dll dnsapi.dll netapi32.dll wtsapi32.dll avrt.dll dwmapi.dll uxtheme.dll d3d11.dll d3d12.dll dxgi.dll dxguid.dll dwrite.dll dcomp.dll dbghelp.dll dbgcore.dll hid.dll imm32.dll propsys.dll winspool.drv wintrust.dll imagehlp.dll msimg32.dll mswsock.dll normaliz.dll winusb.dll mfplat.dll mf.dll mfuuid.dll evr.dll opengl32.dll wlanapi.dll msdmo.dll strmiids.dll ktmw32.dll cabinet.dll authz.dll wldap32.dll wlanutil.dll wevtapi.dll dhcpcsvc.dll dhcpcsvc6.dll urlmon.dll shcore.dll d2d1.dll msasn1.dll winsta.dll sensapi.dll wlanhlp.dll usp10.dll dinput8.dll'.split())
files=[p for p in root.rglob('*') if p.is_file()];names={p.name.lower() for p in files};results={};missing=[]
for p in files:
 if p.suffix.lower() not in ['.exe','.dll','.pyd']:continue
 info=pe(p)
 if not info:raise ValueError('Expected PE file: '+str(p))
 if info['machine']!='0x8664':raise ValueError('Not Windows x64: '+str(p))
 results[str(p.relative_to(root))]=info
 for name in info['imports']:
  if name not in known and name not in names and not name.startswith(('api-ms-win-','ext-ms-win-')):missing.append({'file':str(p.relative_to(root)),'dependency':name})
required=['ClipDock.exe','resources/app.asar','resources/tools/python/python.exe','resources/tools/yt-dlp.pyz','resources/tools/ffmpeg.exe','resources/tools/ffprobe.exe','resources/tools/deno.exe','LICENSE','LICENSES.chromium.html']
for name in required:
 if not (root/name).is_file():raise ValueError('Missing required file: '+name)
if results['ClipDock.exe']['subsystem'] != 2:raise ValueError('ClipDock.exe is not a Windows GUI executable')
if 'Lib/site-packages' not in (root/'resources/tools/python/python314._pth').read_text():raise ValueError('Artwork module path is missing')
if not (root/'resources/tools/python/Lib/site-packages/mutagen/__init__.py').is_file():raise ValueError('Mutagen is missing')
output={'pe_files':len(results),'all_x64':True,'required_files_present':True,'unknown_or_missing_imports':missing,'runtime_executed_on_windows':False,'files':results}
print(json.dumps(output,indent=2))
if missing:sys.exit(1)
