import sys,subprocess,json,base64
from pathlib import Path
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[3]
site=root/'outputs/ClipDock-Windows/vendor/tools/python/Lib/site-packages'
pyz=root/'outputs/ClipDock-Windows/vendor/tools/yt-dlp.pyz'
sys.path[:0]=[str(site),str(pyz)]
from yt_dlp import YoutubeDL
from yt_dlp.postprocessor.embedthumbnail import EmbedThumbnailPP
from mutagen import File
ff=str(root/'outputs/ClipDock.app/Contents/Resources/tools/ffmpeg')
work=Path(__file__).parent/'cover-check';work.mkdir(exist_ok=True)
def call(args):return subprocess.check_output([ff,'-v','error']+args,stderr=subprocess.PIPE)
def h(file):return call(['-i',str(file),'-map','0:a:0','-c','copy','-f','streamhash','-hash','sha256','-']).decode().strip()
cover=work/'cover.jpg';call(['-y','-f','lavfi','-i','color=c=0x334bb5:s=320x180','-frames:v','1',str(cover)])
results=[]
for ext,codec in [('mp3','libmp3lame'),('m4a','aac'),('opus','libopus'),('flac','flac')]:
 audio=work/('tone.'+ext);call(['-y','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a',codec,str(audio)]);before=h(audio)
 info={'filepath':str(audio),'ext':ext,'vcodec':'none','acodec':codec,'thumbnails':[{'filepath':str(cover),'ext':'jpg','width':320,'height':180}],'__files_to_move':{}}
 with YoutubeDL({'ffmpeg_location':str(Path(ff).parent),'quiet':True}) as ydl:EmbedThumbnailPP(ydl,already_have_thumbnail=True).run(info)
 assert before==h(audio),'Audio payload changed: '+ext
 tags=File(audio)
 if ext=='mp3':assert tags.tags.getall('APIC')
 elif ext=='m4a':assert tags.tags.get('covr')
 elif ext=='opus':assert tags.tags.get('metadata_block_picture')
 elif ext=='flac':assert tags.pictures
 results.append(ext);print('PASS',ext,'cover embedded; audio packet hash unchanged')
(Path(__file__).parent/'cover-result.json').write_text(json.dumps({'formats':results,'audio_packet_hashes_preserved':True,'host':'macOS','uses_windows_bundled_mutagen_source':True},indent=2))
