//+------------------------------------------------------------------+
//| KeepAlive: keeps a DEMO account from being closed for inactivity |
//| Once a day, when the account hasn't traded for InpIdleHours and  |
//| the market is open, it buys the smallest lot of the chart's      |
//| symbol and closes it InpHoldSeconds later. Demo accounts only:   |
//| on a real-money account it does nothing.                         |
//+------------------------------------------------------------------+
#property copyright "VelorisCharts"
#property version   "1.00"
#property strict

#include <Trade/Trade.mqh>

input int    InpIdleHours   = 20;      // trade when nothing was traded for this long (hours)
input int    InpHoldSeconds = 60;      // how long the position is held (seconds)
input ulong  InpMagic       = 770077;  // marks this EA's own trades

CTrade   trade;
datetime openedAt = 0;
ulong    openTicket = 0;

int OnInit()
  {
   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
     {
      Print("KeepAlive: not a demo account, doing nothing");
      return(INIT_FAILED);
     }
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(50);
   EventSetTimer(60);
   Print("KeepAlive: running on demo account ", AccountInfoInteger(ACCOUNT_LOGIN), ", symbol ", _Symbol);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason) { EventKillTimer(); }

// The newest deal on the account (any symbol, by hand or by any EA), or 0
datetime LastDealTime()
  {
   if(!HistorySelect(TimeCurrent() - 30 * 86400, TimeCurrent() + 60)) return 0;
   int n = HistoryDealsTotal();
   datetime last = 0;
   for(int i = 0; i < n; i++)
     {
      ulong t = HistoryDealGetTicket(i);
      if(t == 0) continue;
      if(HistoryDealGetInteger(t, DEAL_TYPE) > DEAL_TYPE_SELL) continue; // balance, credit…: not trades
      datetime d = (datetime)HistoryDealGetInteger(t, DEAL_TIME);
      if(d > last) last = d;
     }
   return last;
  }

// The market is open: trading allowed and a fresh price (no trade on a stale weekend quote)
bool MarketOpen()
  {
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED)) return false;
   if(SymbolInfoInteger(_Symbol, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_FULL) return false;
   MqlTick tk;
   if(!SymbolInfoTick(_Symbol, tk)) return false;
   return (TimeCurrent() - tk.time) < 120;
  }

void OnTimer()
  {
   // close our position once it has been held long enough
   if(openTicket != 0)
     {
      if(PositionSelectByTicket(openTicket))
        {
         if(TimeCurrent() - openedAt >= InpHoldSeconds && MarketOpen())
           {
            if(trade.PositionClose(openTicket)) { Print("KeepAlive: closed ", openTicket); openTicket = 0; }
            else Print("KeepAlive: close failed: ", trade.ResultRetcodeDescription());
           }
        }
      else openTicket = 0;     // closed already (by hand or by the broker)
      return;
     }
   // a position of ours left from before a restart: close it
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t != 0 && PositionGetInteger(POSITION_MAGIC) == (long)InpMagic) { openTicket = t; openedAt = 0; return; }
     }
   if(TimeCurrent() - LastDealTime() < InpIdleHours * 3600) return;
   if(!MarketOpen()) return;
   double lot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   if(trade.Buy(lot, _Symbol, 0, 0, 0, "KeepAlive"))
     {
      openTicket = trade.ResultOrder();
      // (the position's ticket: on netting / hedging accounts it equals the order's)
      if(!PositionSelectByTicket(openTicket) && PositionSelect(_Symbol)) openTicket = (ulong)PositionGetInteger(POSITION_TICKET);
      openedAt = TimeCurrent();
      Print("KeepAlive: opened ", lot, " ", _Symbol, " ticket ", openTicket);
     }
   else Print("KeepAlive: buy failed: ", trade.ResultRetcodeDescription());
  }
//+------------------------------------------------------------------+
