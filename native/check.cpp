#include "surface.hpp"
#include <iostream>
#include <cassert>
int main(){
    surface1::Decoder decoder;
    decoder.start(640,480);
    std::vector<uint32_t> pixels;
    uint32_t h[3];int frames=0;
    while(std::cin.read(reinterpret_cast<char*>(h),sizeof h)){
        assert(h[0]<=1048576);
        std::vector<uint8_t> packet(h[0]);
        if(!std::cin.read(reinterpret_cast<char*>(packet.data()),h[0]))return 2;
        decoder.draw(packet,pixels);
        assert(crc32(0,reinterpret_cast<Bytef*>(pixels.data()),pixels.size()*4)==h[1]);
        assert(decoder.samples.size()==h[2]);
        if(h[2])assert(decoder.samples.front()==-8000);
        packet.pop_back();
        try{decoder.draw(packet,pixels);return 3;}catch(const std::runtime_error&){}
        frames++;
    }
    assert(frames==8);
}
