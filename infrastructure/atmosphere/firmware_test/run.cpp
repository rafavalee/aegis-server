// Corre o setup() e o loop() verdadeiros do firmware contra o relógio e o hardware simulados.
#include "firmware.cpp"
#include <cassert>
#include <iostream>
static void run(uint32_t ms){for(uint32_t end=fake.ms+ms;fake.ms<end;fake.ms+=10)loop();}
static void press(){fake.key=0;run(100);fake.key=1;run(100);}
static void send(const char *s){char topic[]="aegis/bedroom/v1/config";receiveCfg(topic,(uint8_t*)s,strlen(s));run(200);}
static bool shows(const char *s){return fake.text.find(s)!=std::string::npos;}
static int failed=0;
static void check(const char *name,bool ok){std::cout<<(ok?"PASS ":"FALHA ")<<name<<"\n";if(!ok)failed=1;}
int main(){
  setup();run(3000);
  check("ecrã ligado na primeira página",fake.on&&shows("AEGIS 1/3")&&shows("21.0 C")&&shows("50 % HR"));
  check("indicador OK dentro da faixa",shows("OK"));
  check("brilho de origem 70 %",fake.contrast==70*255/100);
  std::string pages;int last=-1;std::vector<uint32_t> times;
  for(uint32_t end=fake.ms+16000;fake.ms<end;fake.ms+=10){loop();if(page!=last){last=page;pages+=char('1'+page);times.push_back(fake.ms);}}
  check("roda 1, 2, 3 e volta à 1",pages.find("231")!=std::string::npos||pages.find("1231")!=std::string::npos);
  bool five=times.size()>=4;for(size_t i=2;i<times.size();i++)five&=times[i]-times[i-1]>=4990&&times[i]-times[i-1]<=5020;
  check("cada página dura cinco segundos",five);
  press();check("botão desliga o ecrã",!fake.on);
  run(8000);check("continua desligado, sem voltar sozinho",!fake.on);
  press();check("botão volta a ligar",fake.on);
  bool before=manualOff;fake.key=0;run(20);fake.key=1;run(100);check("um toque de 20 ms é ruído e é ignorado",manualOff==before);
  // versão, modo, brilho, rotação, páginas, noite de, até, tmin, tmax, hmin, hmax, correções, ADC
  send("1,1,20,8,3,23,7,18,26,35,65,0,0,0,4095");
  check("brilho remoto 20 %",fake.contrast==20*255/100);
  times.clear();last=-1;pages.clear();
  for(uint32_t end=fake.ms+34000;fake.ms<end;fake.ms+=10){loop();if(page!=last){last=page;pages+=char('1'+page);times.push_back(fake.ms);}}
  bool eight=times.size()>=4;for(size_t i=2;i<times.size();i++)eight&=times[i]-times[i-1]>=7990&&times[i]-times[i-1]<=8020;
  check("rotação remota de oito segundos",eight);
  check("só as páginas escolhidas",pages.find('3')==std::string::npos&&pages.find('2')!=std::string::npos);
  send("2,1,20,8,1,23,7,22,26,35,65,0,0,0,4095");run(12000);check("limite de conforto muda o indicador para AVISO",shows("AVISO"));
  send("3,0,20,8,1,23,7,18,26,35,65,0,0,0,4095");check("modo desligado apaga o ecrã",!fake.on);
  setenv("TZ","WET0WEST,M3.5.0/1,M10.5.0/2",1);tzset();
  struct tm at{};at.tm_year=126;at.tm_mon=11;at.tm_mday=30;at.tm_hour=23;at.tm_min=30;fake.clock=mktime(&at);
  send("4,2,20,8,1,23,7,18,26,35,65,0,0,0,4095");run(2500);check("modo noite apaga às 23h30",!fake.on);
  fake.clock+=9*3600;run(2500);check("modo noite volta a ligar de manhã",fake.on);
  int kept=cfg.v[0];send("5,1,500,8,1,23,7,18,26,35,65,0,0,0,4095");check("definição inválida é ignorada",cfg.v[0]==kept);
  send("6,1,50,5,7,23,7,18,26,35,65,0,0,500,1500");fake.light=1000;run(2000);check("calibração: meio da escala dá 49 a 50 %",light>=49&&light<=50);
  PubSubClient link;linked=true;run(31000);sendAck(link);check("confirma a revisão e a leitura bruta",link.sent.rfind("13.8,6,1,50,",0)==0&&link.sent.find(",1000,1")!=std::string::npos);
  fake.t=NAN;run(12000);check("sensor sem leitura mostra ERRO",shows("ERRO"));
  cfg=Config{{0,1,70,5,7,23,7,18,26,35,65,0,0,0,4095}};setup();check("definições sobrevivem a um reinício",cfg.v[0]==6&&cfg.v[2]==50);
  return failed;
}
