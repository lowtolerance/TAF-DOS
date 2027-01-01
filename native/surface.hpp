#pragma once
#include <algorithm>
#include <cstdint>
#include <span>
#include <vector>
#include <stdexcept>
#include <zlib.h>

namespace surface1 {
using Bytes=std::span<const uint8_t>;
inline void check(bool ok){if(!ok)throw std::runtime_error("Malformed RBI surface packet");}
inline int word(Bytes p,size_t offset){return p[offset]+256*p[offset+1];}
struct Decoder {
    int w=0,h=0;
    std::vector<uint8_t> previous,work;
    std::vector<int16_t> samples;
    void start(int width,int height){
        check(width>0 && height>0 && width<=2048 && height<=2048 && width*height<=524288);
        w=width;h=height;previous.assign(w*h,0);samples.clear();
    }
    void draw(Bytes packet,std::vector<uint32_t>& pixels){
        check(w && packet.size()>=7 && packet.size()<=1048576 && packet[0]==2);
        const int count=word(packet,1),shift=int(packet[3])-32;
        check(count<=2646 && std::abs(shift)<=std::min(h,32));
        const size_t off=6+(count+1)/2;
        check(packet.size()>off);
        const int stride=(w+31)/32,mask=(stride*((h+15)/16)+7)/8;
        work.resize(768+mask+2*w*h);
        uLongf n=work.size();
        uLong source=packet.size()-off;
        check(uncompress2(work.data(),&n,packet.data()+off,&source)==Z_OK &&
              n>=size_t(768+mask) && source==packet.size()-off);
        uint32_t palette[256];
        for(int i=0;i<256;i++){
            const auto p=work.data()+3*i;
            palette[i]=0xff000000u|(p[0]<<16)|(p[1]<<8)|p[2];
        }
        pixels.resize(w*h);
        std::vector<uint8_t> next(w*h);
        size_t pos=768+mask;
        int i=0;
        while(i<w*h){
            check(pos<n);
            int control=work[pos++],length=(control&127)+1;
            check(length<=w*h-i && (!(control&128)||pos+length<=n));
            for(int j=0;j<length;j++,i++){
                int k=(i/w/16)*stride+(i%w)/32;
                int index=i-((work[768+k/8]>>(k%8))&1)*shift*w;
                int v=(control&128)?work[pos++]:0;
                if(index>=0 && index<w*h)v^=previous[index];
                next[i]=uint8_t(v);
                pixels[i]=palette[v];
            }
        }
        check(pos==n);
        previous.swap(next);
        // Independent adaptive differential block. Low nibble first.
        samples.resize(count);
        int value=word(packet,4)-32768,step=256;
        for(int i=0;i<count;i++){
            int q=(packet[6+i/2]>>(4*(i&1)))&15;
            int m=q&7;
            value=std::clamp(value+(q&8?-1:1)*m*step,-32768,32767);
            step=std::clamp(step*(m>=6?16:m>=4?10:m<=1?6:8)/8,16,4096);
            samples[i]=int16_t(value);
        }
    }
};
}
