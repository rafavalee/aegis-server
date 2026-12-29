// AEGIS Atmosphere V13.8 | ESP32 Dev Module | Estação local
#include <Arduino.h>
#include <Wire.h>
#include <DHT.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <math.h>

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>
#include "secrets.h"
#include "Control.h"

struct Reading {float t,h; int adc; bool good; uint32_t at;};
QueueHandle_t readings;
volatile bool linked=false;

void networkTask(void *unused){
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_NAME,WIFI_KEY);
  configTzTime("WET0WEST,M3.5.0/1,M10.5.0/2","pool.ntp.org","time.cloudflare.com");
  WiFiClientSecure tls;
  tls.setCACert(ROOT_CA);
  tls.setHandshakeTimeout(10);
  PubSubClient mqtt(tls);
  mqtt.setServer("192.168.1.108",8883);
  mqtt.setCallback(receiveCfg);
  mqtt.setKeepAlive(45);
  mqtt.setSocketTimeout(8);
  uint32_t attempt=millis()-15000U,wifiTry=millis(),sent=0;
  bool first=true;
  for(;;){
    uint32_t tick=millis();
    if(WiFi.status()!=WL_CONNECTED){
      linked=false;
      if(tick-wifiTry>=30000U){wifiTry=tick; WiFi.reconnect();Serial.println("Wi-Fi: nova tentativa");}
    }else if(time(nullptr)<1700000000){
      if(tick-wifiTry>15000U){wifiTry=tick;Serial.println("Wi-Fi OK | aguardo NTP");}
    }else{
      if(!mqtt.connected() && tick-attempt>=15000U){
        attempt=tick;
        tls.stop();
        if(mqtt.connect("atmosphere-bedroom","bedroom",MQTT_KEY)){
          if(!mqtt.subscribe("aegis/bedroom/v1/config")){tls.stop();continue;}
          Serial.println("MQTT TLS OK");first=true;
        }else Serial.printf("MQTT erro %d\n",mqtt.state());
      }
      linked=mqtt.connected() && mqtt.loop();
      if(linked)sendAck(mqtt);
      Reading r;
      tick=millis();
      if(linked && (first || tick-sent>=30000U) && xQueuePeek(readings,&r,0)==pdTRUE && tick-r.at<16000U){
        char body[200],nums[48];
        if(r.good) snprintf(nums,sizeof(nums),"\"t\":%.1f,\"h\":%.1f",r.t,r.h);
        else strcpy(nums,"\"t\":null,\"h\":null");
        snprintf(body,sizeof(body),"{\"ts\":%lld,%s,\"adc\":%d,\"rssi\":%d,\"uptime\":%lu}",(long long)time(nullptr),nums,r.adc,(int)WiFi.RSSI(),(unsigned long)(tick/1000));
        if(mqtt.publish("aegis/bedroom/v1/sample",body)){
          sent=tick;first=false;Serial.println("MQTT: leitura enviada");
        }else {tls.stop();linked=false;}
      }
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

constexpr int DATA_PIN=27, LIGHT_PIN=34, KEY_PIN=32;
constexpr int DARK=0, BRIGHT=4095; // ajustar depois de observar o ADC
static_assert(BRIGHT>DARK, "BRIGHT deve ser maior que DARK");
DHT sensor(DATA_PIN,DHT11);
Adafruit_SSD1306 screen(128,64,&Wire,-1);
float temp=NAN,hum=NAN,dew=NAN;
int raw=0,light=0,page=0;
bool oled=false,night=false,manualOff=false,valid=false,measured=false;
uint32_t startAt,previousSample,previousLight,previousDraw,changedAt,pageAt;
bool stable=false,last=false,redraw=true;

int scaled=0;
void readLight(){
  long sum=0;
  for(int i=0;i<16;++i) sum+=analogRead(LIGHT_PIN);
  raw=sum/16;
  scaled=constrain((raw-cfg.v[13])*4095/(cfg.v[14]-cfg.v[13]),0,4095);light=scaled*100/4095;
  if(light<7) night=true;
  if(light>12) night=false;
}
void sample(){
  hum=sensor.readHumidity();
  temp=sensor.readTemperature();
  measured=true;
  valid=isfinite(hum)&&isfinite(temp)&&hum>0&&hum<=100&&temp>=0&&temp<=50;
  if(valid){temp=constrain(temp+cfg.v[11]/10.f,0.f,50.f);hum=constrain(hum+cfg.v[12],1.f,100.f);}
  dew=NAN;
  if(valid){
    float a=logf(hum/100.f)+17.62f*temp/(243.12f+temp);
    dew=243.12f*a/(17.62f-a);
    Serial.printf("T %.1f C | HR %.1f %% | Orvalho ~%.1f C",temp,hum,dew);
  }else Serial.print("DHT11 sem leitura valida | verificar S, + e -");
  Serial.printf(" | Luz %d %% | ADC %d | OLED %s\n",light,raw,oled?"OK":"ausente");
  redraw=true;
}
void button(uint32_t now){
  bool pressed=digitalRead(KEY_PIN)==LOW;
  if(last!=pressed){ last=pressed; changedAt=now; }
  if(now-changedAt<35||pressed==stable)return;
  stable=pressed;
  if(!pressed)return;
  manualOff=!manualOff;
  if(!manualOff){pageAt=now;}
  Serial.printf("Pagina %d | painel %s\n",page+1,manualOff?"OFF":"ON");
  redraw=true;
}
void draw(uint32_t now){
  if(!oled)return;
  panel=(!manualOff&&!offByTime())?1:0;
  if(!panel){
    screen.ssd1306_command(SSD1306_DISPLAYOFF);
    return;
  }
  screen.ssd1306_command(0x81);screen.ssd1306_command(cfg.v[2]*255/100);
  screen.clearDisplay();
  screen.setTextColor(SSD1306_WHITE);
  screen.setTextSize(1);
  screen.setCursor(0,0);
  screen.printf("AEGIS %d/3",page+1);
  screen.setCursor(72,0);
  bool warning=valid&&(temp<cfg.v[7]||temp>cfg.v[8]||hum<cfg.v[9]||hum>cfg.v[10]);
  screen.print(!measured?"INICIO":!valid?"ERRO":warning?"AVISO":"OK");
  if(valid&&!warning)screen.fillRect(118,0,9,9,SSD1306_WHITE);
  else{
    screen.drawRect(118,0,9,9,SSD1306_WHITE);
    if(measured){
      screen.setCursor(120,1);
      screen.print(valid?"!":"X");
    }
  }
  screen.drawFastHLine(0,11,128,SSD1306_WHITE);
  screen.setCursor(0,17);
  if(page==0){
    if(valid){
      screen.setTextSize(2);
      screen.printf("%.1f C",temp);
      screen.setCursor(0,38);
      screen.printf("%.0f %% HR",hum);
    }else screen.print(measured?"DHT11 sem leitura":"A iniciar...");
    screen.setTextSize(1);
    screen.setCursor(0,56);
    screen.printf("Luz %d%%  %s",light,night?"Noite":"");
  }else if(page==1){
    screen.printf("Luz relativa %d%%",light);
    screen.drawRect(0,29,128,7,SSD1306_WHITE);
    if(light)screen.fillRect(2,31,124*light/100,3,SSD1306_WHITE);
    screen.setCursor(0,42);
    screen.printf("ADC %d",raw);
    screen.setCursor(0,55);
    if(valid)screen.printf("Orvalho ~%.1f C",dew);
    else screen.print("Orvalho --");
  }else{
    screen.printf("Atmosphere V13.8\nMQTT %s\nDHT11 %s\nAtivo %lu min",linked?"OK":"--",valid?"OK":"--",(unsigned long)((now-startAt)/60000));
  }
  screen.display();
  screen.ssd1306_command(SSD1306_DISPLAYON);
}
void setup(){
  Serial.begin(115200);
  pinMode(KEY_PIN,INPUT_PULLUP);
  analogReadResolution(12);
  sensor.begin();
  incoming=xQueueCreate(1,sizeof(Config));outgoing=xQueueCreate(1,sizeof(Applied));
  storageOK=prefs.begin("atmos138",false);
  Config prev;
  if(storageOK && prefs.getBytesLength("config")==sizeof(prev) && prefs.getBytes("config",&prev,sizeof(prev))==sizeof(prev)&&validCfg(prev)){cfg=prev;savedOK=true;}
  while(!(cfg.v[4]&(1<<page)))page=(page+1)%3;
  readings=xQueueCreate(1,sizeof(Reading));
  if(!incoming||!outgoing||!readings || xTaskCreate(networkTask,"mqtt",12288,nullptr,1,nullptr)!=pdPASS)
    Serial.println("Sem tarefa MQTT");
  Wire.begin(21,22);
  for(int addr=0x3C;addr<=0x3D;addr++){
    Wire.beginTransmission(addr);
    if(Wire.endTransmission()==0&&screen.begin(SSD1306_SWITCHCAPVCC,addr,false,false)){
      oled=true;Serial.printf("OLED 0x%02X\n",addr);break;
    }
  }
  if(!oled)Serial.println("OLED ausente: verificar SDA, SCL, VCC, GND");
  readLight();
  startAt=millis();pageAt=startAt;previousSample=startAt;previousLight=startAt;
}
void loop(){
  uint32_t now=millis();
  static uint32_t ackAt=0;static bool wasLinked=false;
  bool notify=linked&&!wasLinked;wasLinked=linked;
  Config next;
  if(incoming&&xQueueReceive(incoming,&next,0)){
    if(!savedOK||memcmp(&cfg,&next,sizeof(cfg))){
      if(storageOK&&prefs.putBytes("config",&next,sizeof(next))==sizeof(next)){
        cfg=next;savedOK=true;manualOff=false;page=0;pageAt=now;
        while(!(cfg.v[4]&(1<<page)))page=(page+1)%3;
        readLight();valid=false;previousSample=now-8000U;redraw=true;
        if(readings)xQueueReset(readings);
      }else savedOK=false;
    }
    notify=true;
  }
  button(now);
  if(now-previousLight>=500){previousLight=now;readLight();}
  if(now-previousSample>=(measured?10000U:2000U)){previousSample=now;sample();
    Reading r={temp,hum,scaled,valid,now};
    if(readings)xQueueOverwrite(readings,&r);}
  if(!manualOff && now-pageAt>=uint32_t(cfg.v[3])*1000U){do{page=(page+1)%3;}while(!(cfg.v[4]&(1<<page)));pageAt=now;redraw=true;}
  if(redraw||(!manualOff&&now-previousDraw>=2000)){redraw=false;previousDraw=now;draw(now);}
  static int lastPanel=-2;
  if(outgoing&&linked&&(notify||panel!=lastPanel||now-ackAt>=30000U)){
    Applied a={cfg,panel,raw,savedOK?1:0};xQueueOverwrite(outgoing,&a);ackAt=now;lastPanel=panel;
  }
  delay(5);
}
