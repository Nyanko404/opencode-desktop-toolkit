"""監控儀表板的統計：只輸出計數、時間與工具名稱，不輸出對話內容。資料庫以唯讀開啟。"""
import datetime as dt, json, pathlib, sqlite3
from collections import Counter, defaultdict
def num(v):return v if type(v) in (int,float) and v>=0 else 0
def insight(db,now=None):
    now=now or dt.datetime.now()
    midnight=now.replace(hour=0,minute=0,second=0,microsecond=0)
    ms=lambda d:int(d.timestamp()*1000)
    today,yesterday,start,end=ms(midnight),ms(midnight-dt.timedelta(days=1)),ms(midnight-dt.timedelta(days=29)),ms(now)
    # 工具逐筆只取名稱、狀態與時間。
    tools=defaultdict(lambda:[0,0,0,0]);with_tools=set();calls=failed=0
    for mid,ts,name,status,created,ran,done in db.execute("""select m.id,m.time_created,json_extract(p.value,'$.name'),json_extract(p.value,'$.state.status'),
      json_extract(p.value,'$.time.created'),json_extract(p.value,'$.time.ran'),json_extract(p.value,'$.time.completed')
      from session_message m,json_each(case when json_valid(m.data) then m.data else '{}' end,'$.content') p
      where m.type='assistant' and m.time_created between ? and ? and p.type='object' and json_extract(p.value,'$.type')='tool'""",(start,end)):
        with_tools.add(mid)
        if status not in ('completed','error'):continue
        row=tools[name or '未命名'];row[0]+=1;row[1]+=status=='error'
        begin=ran or created
        if num(begin) and num(done)>=num(begin):row[2]+=done-begin;row[3]+=1
        if ts>=today:calls+=1;failed+=status=='error'
    hours=[0]*24;pace=defaultdict(lambda:[0,0,0]);sessions=set();turns=[];asked=steps=output=before=total_steps=0
    sid=began=last=None
    def close():
        if began is not None and last is not None and began>=today:turns.append(last-began)
    for mid,session,kind,ts,provider,model,raw,created,streamed,done in db.execute("""select id,session_id,type,time_created,json_extract(data,'$.model.providerID'),json_extract(data,'$.model.id'),
      json_extract(data,'$.tokens'),json_extract(data,'$.time.created'),json_extract(data,'$.time.streamed'),json_extract(data,'$.time.completed')
      from session_message where type in ('user','assistant','compaction') and json_valid(data) and time_created between ? and ? order by session_id,seq""",(start,end)):
        if session!=sid or kind=='user':
            close();sid=session;began=ts if kind=='user' else None;last=None
        if kind=='user':
            asked+=ts>=today;continue
        t=json.loads(raw) if raw else {}
        t=t if isinstance(t,dict) else {}
        cache=t.get('cache') or {}
        out=num(t.get('output'))+num(t.get('reasoning'))
        total=out+num(t.get('input'))+num(cache.get('read'))+num(cache.get('write'))
        if ts>=today:hours[dt.datetime.fromtimestamp(ts/1000).hour]+=total
        elif ts>=yesterday:before+=total
        if kind!='assistant':continue
        total_steps+=1
        if num(done) and began is not None and done>=began:last=done
        if ts>=today:steps+=1;output+=out;sessions.add(session)
        # 有工具的步驟若沒有串流結束時間，完成時間會含工具執行，不計入速度。
        stop=streamed or (None if mid in with_tools else done)
        if out and num(created) and num(stop) and stop-created>200:
            row=pace[(provider or '未分類')+' / '+(model or '未回報')];row[0]+=out;row[1]+=stop-created;row[2]+=1
    close()
    return dict(steps30=total_steps,hour=now.hour,hours=hours,
        today=dict(total=sum(hours),before=before,asked=asked,steps=steps,output=output,calls=calls,failed=failed,sessions=len(sessions),turn=round(sum(turns)/len(turns)) if turns else None),
        tools=[[k,v[0],v[1],round(v[2]/v[3]) if v[3] else None] for k,v in sorted(tools.items(),key=lambda x:-x[1][0])[:8]],
        pace=sorted([[k,round(1000*v[0]/v[1],1),v[2]] for k,v in pace.items()],key=lambda x:-x[1])[:6])
if __name__=='__main__':
    uri=(pathlib.Path.home()/'.local/share/opencode/opencode.db').as_uri()+'?mode=ro'
    with sqlite3.connect(uri,uri=True) as db:print(json.dumps(insight(db)))
