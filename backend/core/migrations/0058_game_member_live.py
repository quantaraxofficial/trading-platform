from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0057_trading_games')]

    operations = [
        migrations.AddField(model_name='gamemember', name='live', field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name='tradinggame', name='criteria', field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name='tradinggame', name='combine', field=models.CharField(default='priority', max_length=10)),
        migrations.AddField(model_name='tradinggame', name='description', field=models.TextField(blank=True, default='')),
        migrations.AddField(model_name='tradinggame', name='preview_parts', field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name='tradinggame', name='prize', field=models.CharField(blank=True, default='', max_length=300)),
    ]
