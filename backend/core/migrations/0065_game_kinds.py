from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0064_game_players_see_live')]
    operations = [
        migrations.AddField(model_name='tradinggame', name='kind', field=models.CharField(choices=[('trade', 'Trading'), ('predict', 'Prediction')], default='trade', max_length=10)),
        migrations.AddField(model_name='tradinggame', name='horizon_minutes', field=models.PositiveIntegerField(blank=True, null=True)),
        migrations.AddField(model_name='tradinggame', name='allowed_intervals', field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name='gamemember', name='prediction', field=models.JSONField(blank=True, null=True)),
    ]
