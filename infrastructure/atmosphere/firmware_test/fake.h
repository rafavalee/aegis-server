// Hardware simulado, só para testar a lógica do firmware no PC. Nada disto vai para o ESP32.
#pragma once
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <map>
#include <string>
#include <vector>
using std::isfinite;
typedef uint8_t byte;
struct Fake{uint32_t ms=0;int key=1,light=2000,command=-1,contrast=-1;float t=21,h=50;bool on=false;std::string text;time_t clock=1800000000;std::map<std::string,std::string> flash;};
inline Fake fake;
inline time_t fake_time(time_t *t){if(t)*t=fake.clock;return fake.clock;}
#define time fake_time
#define LOW 0
#define INPUT_PULLUP 0
#define PROGMEM
#define constrain(x,a,b) ((x)<(a)?(a):(x)>(b)?(b):(x))
inline uint32_t millis(){return fake.ms;}
inline int digitalRead(int){return fake.key;}
inline int analogRead(int){return fake.light;}
inline void delay(int){}
inline void pinMode(int,int){}
inline void analogReadResolution(int){}
inline void configTzTime(const char*,const char*,const char*){}
struct String{std::string s;String(const char *c=""):s(c){}String &operator+=(const char *c){s+=c;return *this;}String &operator+=(int n){s+=std::to_string(n);return *this;}const char *c_str()const{return s.c_str();}};
struct SerialPort{void begin(int){}void print(const char*){}void println(const char*){}void printf(const char*,...){}};
inline SerialPort Serial;
// Filas de um só lugar, como no firmware.
struct Queue{std::vector<char> data;size_t size;};
typedef Queue *QueueHandle_t;
#define pdTRUE 1
#define pdPASS 1
#define pdMS_TO_TICKS(x) (x)
inline QueueHandle_t xQueueCreate(int,size_t n){return new Queue{{},n};}
inline int xQueueOverwrite(QueueHandle_t q,const void *p){q->data.assign((const char*)p,(const char*)p+q->size);return 1;}
inline int xQueuePeek(QueueHandle_t q,void *p,int){if(q->data.empty())return 0;memcpy(p,q->data.data(),q->size);return 1;}
inline int xQueueReceive(QueueHandle_t q,void *p,int){int ok=xQueuePeek(q,p,0);q->data.clear();return ok;}
inline void xQueueReset(QueueHandle_t q){q->data.clear();}
inline int xTaskCreate(void(*)(void*),const char*,int,void*,int,void*){return pdPASS;}
inline void vTaskDelay(int){}
struct WireBus{void begin(int,int){}void beginTransmission(int){}int endTransmission(){return 0;}};
inline WireBus Wire;
#define DHT11 11
struct DHT{DHT(int,int){}void begin(){}float readHumidity(){return fake.h;}float readTemperature(){return fake.t;}};
#define SSD1306_WHITE 1
#define SSD1306_SWITCHCAPVCC 2
#define SSD1306_DISPLAYOFF 0xAE
#define SSD1306_DISPLAYON 0xAF
struct Adafruit_SSD1306{
  std::string draft;
  template<class...A>Adafruit_SSD1306(A...){}
  bool begin(int,int,bool,bool){return true;}
  void ssd1306_command(int c){if(fake.command==0x81){fake.contrast=c;fake.command=-1;return;}if(c==0x81)fake.command=c;if(c==SSD1306_DISPLAYON)fake.on=true;if(c==SSD1306_DISPLAYOFF)fake.on=false;}
  void clearDisplay(){draft.clear();}void setTextColor(int){}void setTextSize(int){}void setCursor(int,int){draft+='\n';}
  void print(const char *s){draft+=s;}
  void printf(const char *f,...){char b[300];va_list a;va_start(a,f);vsnprintf(b,sizeof(b),f,a);va_end(a);draft+=b;}
  void drawRect(int,int,int,int,int){}void fillRect(int,int,int,int,int){}void drawFastHLine(int,int,int,int){}void drawLine(int,int,int,int,int){}
  void display(){fake.text=draft;}
};
#define WIFI_STA 1
#define WL_CONNECTED 3
struct WiFiPort{void mode(int){}void setAutoReconnect(bool){}void begin(const char*,const char*){}int status(){return WL_CONNECTED;}void reconnect(){}int RSSI(){return -60;}};
inline WiFiPort WiFi;
struct WiFiClientSecure{void setCACert(const char*){}void setHandshakeTimeout(int){}void stop(){}};
struct PubSubClient{
  std::string sent;
  PubSubClient(){}PubSubClient(WiFiClientSecure&){}
  void setServer(const char*,int){}void setCallback(void(*)(char*,uint8_t*,unsigned)){}void setKeepAlive(int){}void setSocketTimeout(int){}
  bool connected(){return true;}bool connect(const char*,const char*,const char*){return true;}bool subscribe(const char*){return true;}bool loop(){return true;}int state(){return 0;}
  bool publish(const char*,const char *m){sent=m;return true;}
};
struct Preferences{
  bool begin(const char*,bool){return true;}
  size_t getBytesLength(const char *k){return fake.flash.count(k)?fake.flash[k].size():0;}
  size_t getBytes(const char *k,void *p,size_t n){memcpy(p,fake.flash[k].data(),n);return n;}
  size_t putBytes(const char *k,const void *p,size_t n){fake.flash[k].assign((const char*)p,n);return n;}
};
