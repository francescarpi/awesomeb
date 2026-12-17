import {
  iniPrompts,
  iniAnchors,
  iniWebAuth,
  iniMedia,
  iniCall,
  iniUrlInfo,
  iniAdBlocker,
} from './tab/';

iniAdBlocker();
iniAnchors();
iniPrompts();
iniWebAuth();
iniMedia();
iniCall();
iniUrlInfo();
