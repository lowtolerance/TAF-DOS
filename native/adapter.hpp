// Included by Relay's rbi_engine.hpp inside relay::rbi.
class SurfaceDecoder final : public Decoder {
    std::unique_ptr<Decoder> fallback;
    Audio sink;
    surface1::Decoder surface;
    bool active=false;
public:
    SurfaceDecoder(std::string_view code,Audio s)
      : fallback(std::make_unique<Runtime>(code,s)),sink(std::move(s)) {}
    void reset() noexcept override {
        if(active && sink){try{sink(nullptr,0,0,0);}catch(...){}}
        active=false;fallback->reset();
    }
    void start(Bytes json) override {
        reset();
        std::string_view data(reinterpret_cast<const char*>(json.data()),json.size());
        constexpr std::string_view prefix=R"({"setup":{"surface1":[)";
        if(!data.starts_with(prefix)){fallback->start(json);return;}
        data.remove_prefix(prefix.size());
        auto number=[&](){
            int n=0;
            while(!data.empty() && data.front()>='0' && data.front()<='9'){
                n=n*10+data.front()-'0';surface1::check(n<=2048);data.remove_prefix(1);
            }
            return n;
        };
        int w=number();surface1::check(data.starts_with(","));data.remove_prefix(1);
        int h=number();surface1::check(data==R"(]},"images":[]})");
        surface.start(w,h);active=true;
    }
    void draw(Bytes b,Image& image) override {
        if(!active){fallback->draw(b,image);return;}
        surface.draw(b,image.pixels);image.w=surface.w;image.h=surface.h;
        if(sink && !surface.samples.empty())sink(surface.samples.data(),surface.samples.size(),22050,1);
    }
};
