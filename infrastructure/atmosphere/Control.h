#pragma once
#include <Preferences.h>
#include <errno.h>
struct Config{int v[15];};
Config cfg={{0,1,70,5,7,23,7,18,26,35,65,0,0,0,4095}};
struct Applied{Config c; int display,adc,saved;};
QueueHandle_t incoming,outgoing;
Preferences prefs;
bool storageOK=false,savedOK=false;
int panel=-1;
bool validCfg(const Config &c){
 const int low[]={0,0,1,3,1,0,0,0,1,1,2,-50,-15,0,100};
 const int high[]={2147483647,2,100,60,7,23,23,49,50,99,100,50,15,3995,4095};
 for(int i=0;i<15;i++)if(c.v[i]<low[i]||c.v[i]>high[i])return false;
 return c.v[5]!=c.v[6]&&c.v[7]<c.v[8]&&c.v[9]<c.v[10]&&c.v[14]-c.v[13]>=100;
}
void receiveCfg(char* topic,uint8_t* payload,unsigned int n){
 if(strcmp(topic,"aegis/bedroom/v1/config")||!n||n>150)return;
 char buf[151];memcpy(buf,payload,n);buf[n]=0;
 char *p=buf,*end;Config c;
 for(int i=0;i<15;i++){
  errno=0;long x=strtol(p,&end,10);
  if(errno||end==p||x>2147483647L||x< -50||(i<14?*end!=',':end!=buf+n))return;
  c.v[i]=x;p=end+1;
 }
 if(validCfg(c))xQueueOverwrite(incoming,&c);
}
void sendAck(PubSubClient &mqtt){
 Applied a;
 if(!xQueueReceive(outgoing,&a,0))return;
 String msg="13.8";
 for(int x:a.c.v){msg+=",";msg+=x;}
 msg+=",";msg+=a.display;msg+=",";msg+=a.adc;msg+=",";msg+=a.saved;
 mqtt.publish("aegis/bedroom/v1/ack",msg.c_str());
}
bool quietHour(int hour,int start,int stop){
 return start>stop?(hour>=start||hour<stop):(hour>=start&&hour<stop);
}
bool offByTime(){
 if(cfg.v[1]!=2)return cfg.v[1]==0;
 time_t ts=time(nullptr);struct tm lt;
 if(ts<1700000000||!localtime_r(&ts,&lt))return false;
 return quietHour(lt.tm_hour,cfg.v[5],cfg.v[6]);
}
