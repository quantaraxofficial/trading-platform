'use client';
import React, { useState, useEffect, useCallback } from 'react';
import SiteFooter from './SiteFooter';
import SiteNav from './SiteNav';
import { TrendingUp, BarChart3, LineChart, Activity, Zap, Shield, Globe, ArrowRight, Menu, X, Target, LayoutTemplate } from 'lucide-react';
import RollingBitcoin from './RollingBitcoin';
import ComingSoon from './ComingSoon';
import AboutSection from './AboutSection';
import SiteUserMenu from './SiteUserMenu';
import { useAuth } from '@/context/AuthContext';

export default function LandingPage() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  // Signed in: the profile icon instead of "Log in" (nav), "Your profile" instead of it (hero);
  // "Log in" only once the sign-in has been read (no flash for a signed-in visitor)
  const { user, loading } = useAuth();

  useEffect(() => {
    document.title = 'VelorisCharts | Professional Trading Made Simple';
  }, []);

  useEffect(() => {
    let ticking = false;
    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          setScrollY(window.scrollY);
          ticking = false;
        });
        ticking = true;
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveFeature((prev) => (prev + 1) % 6);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const scrollToSection = useCallback((sectionId: string) => {
    const element = document.getElementById(sectionId);
    if (element) {
      const navbarHeight = 80;
      const elementPosition = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: elementPosition - navbarHeight,
        behavior: 'smooth',
      });
    }
    setIsMenuOpen(false);
  }, []);

  const features = [
    { icon: <TrendingUp className="w-8 h-8" />, title: "Advanced Charting", description: "Professional-grade charts with multiple drawing tools and technical indicators" },
    { icon: <Activity className="w-8 h-8" />, title: "Real-time Analysis", description: "Live market data with instant updates and customizable timeframes" },
    { icon: <Shield className="w-8 h-8" />, title: "Risk Management", description: "Built-in position sizing, stop-loss, and risk-reward calculation tools" },
    { icon: <Zap className="w-8 h-8" />, title: "Lightning Fast", description: "Optimized performance for smooth scrolling and instant chart interactions" },
    { icon: <Target className="w-8 h-8" />, title: "Strategy Backtesting", description: "Pine Script strategies tested with TradingView's order fills, any date range back through history" },
    { icon: <LayoutTemplate className="w-8 h-8" />, title: "Indicator & Strategy Templates", description: "Save indicators and your own scripts with their settings as templates, kept in your account on every device" }
  ];

  const stats = [
    { value: "10K+", label: "Active Traders" },
    { value: "50M+", label: "Charts Analyzed" },
    { value: "99.9%", label: "Uptime" },
    { value: "24/7", label: "Support" }
  ];

  const tools = [
    { name: "Trendlines", icon: <LineChart className="w-6 h-6" /> },
    { name: "Shapes", icon: <Target className="w-6 h-6" /> },
    { name: "Fibonacci", icon: <BarChart3 className="w-6 h-6" /> },
    { name: "Curves", icon: <Activity className="w-6 h-6" /> },
    { name: "Text", icon: <Globe className="w-6 h-6" /> },
    { name: "Risk Tools", icon: <Shield className="w-6 h-6" /> }
  ];

  return (
    <div data-site-page className="bg-gradient-to-br from-black via-purple-950 to-black text-white overflow-x-hidden">
      {/* Background Blobs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 0 }}>
        <div className="blob blob-1"></div>
        <div className="blob blob-2"></div>
        <div className="blob blob-3"></div>
      </div>

      {/* Navigation (shared by every site page) */}
      <SiteNav active="/" />

      {/* Hero Section */}
      <section className="relative flex items-center justify-center px-6 pt-32 pb-20 overflow-hidden" style={{ zIndex: 1, minHeight: '100vh' }}>
        <RollingBitcoin />
        <div className="container mx-auto text-center relative" style={{ zIndex: 2 }}>
          <div className="max-w-4xl mx-auto">
            <h1 className="text-5xl md:text-7xl font-bold mb-6 animate-fade-in-up">
              <span className="bg-gradient-to-r from-purple-400 via-pink-400 to-indigo-400 bg-clip-text text-transparent">Professional Trading</span>
              <br /><span className="text-white">Made Simple</span>
            </h1>
            <p className="text-xl md:text-2xl text-purple-400 mb-8 animate-fade-in-up animation-delay-200">
              Advanced charting tools, real-time analysis, and intelligent risk management all in one powerful platform.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center animate-fade-in-up animation-delay-400">
              <a href="/chart" className="bg-gradient-to-r from-purple-700 to-indigo-700 hover:from-purple-800 hover:to-indigo-800 px-8 py-4 rounded-lg font-semibold text-lg transition-all transform hover:scale-105 flex items-center justify-center">
                Open the chart <ArrowRight className="inline-block ml-2 w-5 h-5" />
              </a>
              <a href={user ? '/profile' : '/login'} className="border-2 border-purple-600 hover:border-white px-8 py-4 rounded-lg font-semibold text-lg transition-all flex items-center justify-center">
                {user ? 'Your profile' : 'Log in'}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="py-20 px-6" style={{ zIndex: 1, position: 'relative' }}>
        <div className="container mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-bold mb-4">
              <span className="bg-gradient-to-r from-purple-400 to-indigo-400 bg-clip-text text-transparent">Powerful Features</span>
            </h2>
            <p className="text-xl text-purple-400 max-w-2xl mx-auto">Everything you need to analyze markets and execute trades with confidence.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {features.map((feature, index) => (
              <div key={index} className={`group relative overflow-hidden bg-purple-950/60 backdrop-blur-sm border border-purple-800/50 rounded-xl p-6 transition-all duration-500 hover:-translate-y-1.5 hover:border-purple-500 hover:shadow-[0_14px_40px_-12px_rgba(180,180,190,0.65)] motion-reduce:transition-none ${activeFeature === index ? 'scale-105 border-purple-600 shadow-xl' : ''}`}>
                <span aria-hidden className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/[0.07] to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full motion-reduce:hidden" />
                <div className="inline-block text-purple-500 mb-4 transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-6 group-hover:text-purple-300 motion-reduce:transform-none">{feature.icon}</div>
                <h3 className="text-xl font-bold text-white mb-2">{feature.title}</h3>
                <p className="text-purple-200">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* About us ("About Us" in the top bar scrolls here) */}
      <AboutSection />

      {/* Coming soon: what the next version adds */}
      <section id="coming-soon" className="py-20 px-6" style={{ zIndex: 1, position: 'relative' }}>
        <div className="container mx-auto">
          <ComingSoon />
        </div>
      </section>

      <SiteFooter />

      <style jsx global>{`
        .blob { position: absolute; border-radius: 50%; filter: blur(80px); opacity: 0.15; will-change: opacity; transform: translateZ(0); animation: pulse-blob 6s ease-in-out infinite; }
        .blob-1 { width: 320px; height: 320px; background: #2a2a2e; top: -80px; right: -80px; }
        .blob-2 { width: 320px; height: 320px; background: #2a2a2e; bottom: -80px; left: -80px; }
        .blob-3 { width: 384px; height: 384px; background: #2a2a2e; top: 50%; left: 50%; transform: translate3d(-50%, -50%, 0); opacity: 0.08; }
        @keyframes pulse-blob { 0%, 100% { opacity: 0.15; } 50% { opacity: 0.25; } }
        @keyframes fade-in-up { from { opacity: 0; transform: translate3d(0, 30px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
        .animate-fade-in-up { animation: fade-in-up 0.8s ease-out forwards; will-change: transform, opacity; }
        .animation-delay-200 { animation-delay: 200ms; }
        .animation-delay-400 { animation-delay: 400ms; }
      `}</style>
    </div>
  );
}
